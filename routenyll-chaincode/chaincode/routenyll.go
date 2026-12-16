package chaincode

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	"github.com/hyperledger/fabric-contract-api-go/v2/contractapi"
)

type RoutenyllContract struct {
	contractapi.Contract
}

type Organization struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Country   string `json:"country"`
	OrgType   string `json:"orgType"`
	CreatedAt string `json:"createdAt"`
	UpdatedAt string `json:"updatedAt"`
}

type Batch struct {
	BatchID                 string `json:"batchId"`
	ProductName             string `json:"productName"`
	Manufacturer            string `json:"manufacturer,omitempty" metadata:",optional"`
	OriginOrgID             string `json:"originOrgId"`
	OriginOrgName           string `json:"originOrgName"`
	CurrentCustodian        string `json:"currentCustodian"`
	CurrentCustodianOrgID   string `json:"currentCustodianOrgId,omitempty" metadata:",optional"`
	CurrentCustodianOrgName string `json:"currentCustodianOrgName,omitempty" metadata:",optional"`
	Origin                  string `json:"origin"`
	Status                  string `json:"status"`
	CreatedAt               string `json:"createdAt"`
}

type CustodyRecord struct {
	BatchID          string `json:"batchId"`
	FromOrganization string `json:"fromOrganization"`
	ToOrganization   string `json:"toOrganization"`
	FromOrgID        string `json:"fromOrgId,omitempty"`
	ToOrgID          string `json:"toOrgId,omitempty"`
	Timestamp        string `json:"timestamp"`
	TransactionID    string `json:"transactionId"`
	Notes            string `json:"notes"`
}

func validOrgType(value string) bool {
	return value == "Manufacturer" || value == "Distributor" || value == "Market"
}

func (s *RoutenyllContract) UpsertOrganization(
	ctx contractapi.TransactionContextInterface,
	organizationJSON string,
) error {
	var organization Organization
	if err := json.Unmarshal([]byte(organizationJSON), &organization); err != nil {
		return fmt.Errorf("invalid organization JSON: %w", err)
	}

	organization.ID = strings.TrimSpace(organization.ID)
	organization.Name = strings.TrimSpace(organization.Name)
	organization.Country = strings.TrimSpace(organization.Country)
	organization.OrgType = strings.TrimSpace(organization.OrgType)

	if organization.ID == "" || organization.Name == "" {
		return fmt.Errorf("organization ID and name are required")
	}
	if !validOrgType(organization.OrgType) {
		return fmt.Errorf("organization type must be Manufacturer, Distributor, or Market")
	}

	stub := ctx.GetStub()
	key := "ORG-" + organization.ID

	existingJSON, err := stub.GetState(key)
	if err != nil {
		return fmt.Errorf("failed to read organization: %w", err)
	}

	iterator, err := stub.GetStateByRange("ORG-", "ORG.")
	if err != nil {
		return fmt.Errorf("failed to check organization names: %w", err)
	}
	defer iterator.Close()

	normalizedName := strings.ToLower(organization.Name)
	for iterator.HasNext() {
		entry, err := iterator.Next()
		if err != nil {
			return fmt.Errorf("failed to read organization entry: %w", err)
		}
		if entry.Key == key {
			continue
		}

		var existing Organization
		if err := json.Unmarshal(entry.Value, &existing); err != nil {
			return fmt.Errorf("failed to decode existing organization: %w", err)
		}
		if strings.ToLower(strings.TrimSpace(existing.Name)) == normalizedName {
			return fmt.Errorf("an organization with this name already exists")
		}
	}

	timestamp, err := stub.GetTxTimestamp()
	if err != nil {
		return fmt.Errorf("failed to get transaction timestamp: %w", err)
	}
	now := timestamp.AsTime().UTC().Format("2006-01-02T15:04:05Z")

	if existingJSON != nil {
		var existing Organization
		if err := json.Unmarshal(existingJSON, &existing); err != nil {
			return fmt.Errorf("failed to decode existing organization: %w", err)
		}
		organization.CreatedAt = existing.CreatedAt
	} else if organization.CreatedAt == "" {
		organization.CreatedAt = now
	}

	organization.UpdatedAt = now

	data, err := json.Marshal(organization)
	if err != nil {
		return fmt.Errorf("failed to serialize organization: %w", err)
	}
	return stub.PutState(key, data)
}

func (s *RoutenyllContract) ReadOrganization(
	ctx contractapi.TransactionContextInterface,
	organizationID string,
) (*Organization, error) {
	data, err := ctx.GetStub().GetState("ORG-" + organizationID)
	if err != nil {
		return nil, fmt.Errorf("failed to read organization: %w", err)
	}
	if data == nil {
		return nil, fmt.Errorf("organization %s does not exist", organizationID)
	}

	var organization Organization
	if err := json.Unmarshal(data, &organization); err != nil {
		return nil, fmt.Errorf("failed to decode organization: %w", err)
	}
	return &organization, nil
}

func (s *RoutenyllContract) GetAllOrganizations(
	ctx contractapi.TransactionContextInterface,
) ([]*Organization, error) {
	iterator, err := ctx.GetStub().GetStateByRange("ORG-", "ORG.")
	if err != nil {
		return nil, fmt.Errorf("failed to retrieve organizations: %w", err)
	}
	defer iterator.Close()

	var organizations []*Organization
	for iterator.HasNext() {
		entry, err := iterator.Next()
		if err != nil {
			return nil, fmt.Errorf("failed to read organization: %w", err)
		}

		var organization Organization
		if err := json.Unmarshal(entry.Value, &organization); err != nil {
			return nil, fmt.Errorf("failed to decode organization: %w", err)
		}
		organizations = append(organizations, &organization)
	}
	return organizations, nil
}

// RegisterBatch registers a batch against a manufacturer stored on the ledger.
func (s *RoutenyllContract) RegisterBatch(
	ctx contractapi.TransactionContextInterface,
	batchID string,
	productName string,
	originOrgID string,
	origin string,
) error {
	batchID = strings.TrimSpace(batchID)
	productName = strings.TrimSpace(productName)
	originOrgID = strings.TrimSpace(originOrgID)
	origin = strings.TrimSpace(origin)

	if batchID == "" || productName == "" || originOrgID == "" || origin == "" {
		return fmt.Errorf("batch ID, product name, origin organization, and origin are required")
	}
	if strings.HasPrefix(batchID, "ORG-") {
		return fmt.Errorf("batch IDs cannot use the reserved ORG- prefix")
	}

	existing, err := ctx.GetStub().GetState(batchID)
	if err != nil {
		return fmt.Errorf("failed to read ledger: %w", err)
	}
	if existing != nil {
		return fmt.Errorf("batch %s already exists", batchID)
	}

	manufacturer, err := s.ReadOrganization(ctx, originOrgID)
	if err != nil {
		return err
	}
	if manufacturer.OrgType != "Manufacturer" {
		return fmt.Errorf("origin organization must have the Manufacturer type")
	}

	clientMSP, err := ctx.GetClientIdentity().GetMSPID()
	if err != nil {
		return fmt.Errorf("failed to identify registering organization: %w", err)
	}
	if clientMSP != "Org1MSP" && clientMSP != "Org2MSP" {
		return fmt.Errorf("registering organization is not recognized")
	}

	timestamp, err := ctx.GetStub().GetTxTimestamp()
	if err != nil {
		return fmt.Errorf("failed to get transaction timestamp: %w", err)
	}

	batch := Batch{
		BatchID:                 batchID,
		ProductName:             productName,
		OriginOrgID:             manufacturer.ID,
		OriginOrgName:           manufacturer.Name,
		CurrentCustodian:        clientMSP,
		CurrentCustodianOrgID:   manufacturer.ID,
		CurrentCustodianOrgName: manufacturer.Name,
		Origin:                  origin,
		Status:                  "REGISTERED",
		CreatedAt:               timestamp.AsTime().UTC().Format("2006-01-02T15:04:05Z"),
	}

	data, err := json.Marshal(batch)
	if err != nil {
		return fmt.Errorf("failed to serialize batch: %w", err)
	}
	return ctx.GetStub().PutState(batchID, data)
}

func (s *RoutenyllContract) ReadBatch(
	ctx contractapi.TransactionContextInterface,
	batchID string,
) (*Batch, error) {
	data, err := ctx.GetStub().GetState(batchID)
	if err != nil {
		return nil, fmt.Errorf("failed to read batch: %w", err)
	}
	if data == nil {
		return nil, fmt.Errorf("batch %s does not exist", batchID)
	}

	var batch Batch
	if err := json.Unmarshal(data, &batch); err != nil {
		return nil, fmt.Errorf("failed to deserialize batch: %w", err)
	}
	return &batch, nil
}

func (s *RoutenyllContract) BatchExists(
	ctx contractapi.TransactionContextInterface,
	batchID string,
) (bool, error) {
	data, err := ctx.GetStub().GetState(batchID)
	if err != nil {
		return false, fmt.Errorf("failed to check batch: %w", err)
	}
	return data != nil, nil
}

// TransferCustody records a handoff between business organizations.
// Fabric MSP identity remains separate from the business custodian.
func (s *RoutenyllContract) TransferCustody(
	ctx contractapi.TransactionContextInterface,
	batchID string,
	newCustodianOrgID string,
	notes string,
) error {
	batch, err := s.ReadBatch(ctx, batchID)
	if err != nil {
		return err
	}

	clientMSP, err := ctx.GetClientIdentity().GetMSPID()
	if err != nil {
		return fmt.Errorf("failed to identify organization: %w", err)
	}
	if batch.CurrentCustodian != clientMSP {
		return fmt.Errorf("only the current Fabric custodian can transfer this batch")
	}

	recipient, err := s.ReadOrganization(ctx, newCustodianOrgID)
	if err != nil {
		return err
	}
	if recipient.ID == batch.CurrentCustodianOrgID {
		return fmt.Errorf("batch is already held by this organization")
	}

	timestamp, err := ctx.GetStub().GetTxTimestamp()
	if err != nil {
		return fmt.Errorf("failed to get transaction timestamp: %w", err)
	}

	fromName := batch.CurrentCustodianOrgName
	if fromName == "" {
		fromName = batch.CurrentCustodian
	}

	record := CustodyRecord{
		BatchID:          batchID,
		FromOrganization: fromName,
		ToOrganization:   recipient.Name,
		FromOrgID:        batch.CurrentCustodianOrgID,
		ToOrgID:          recipient.ID,
		Timestamp:        timestamp.AsTime().UTC().Format("2006-01-02T15:04:05Z"),
		TransactionID:    ctx.GetStub().GetTxID(),
		Notes:            notes,
	}

	recordJSON, err := json.Marshal(record)
	if err != nil {
		return fmt.Errorf("failed to serialize custody record: %w", err)
	}

	historyKey, err := ctx.GetStub().CreateCompositeKey(
		"custody",
		[]string{batchID, record.TransactionID},
	)
	if err != nil {
		return fmt.Errorf("failed to create custody history key: %w", err)
	}
	if err := ctx.GetStub().PutState(historyKey, recordJSON); err != nil {
		return fmt.Errorf("failed to save custody record: %w", err)
	}

	batch.CurrentCustodianOrgID = recipient.ID
	batch.CurrentCustodianOrgName = recipient.Name
	// This is the Fabric transaction signer, not the business organization ID.
	batch.CurrentCustodian = clientMSP

	updated, err := json.Marshal(batch)
	if err != nil {
		return fmt.Errorf("failed to serialize updated batch: %w", err)
	}
	return ctx.GetStub().PutState(batchID, updated)
}

func (s *RoutenyllContract) GetBatchHistory(
	ctx contractapi.TransactionContextInterface,
	batchID string,
) ([]*CustodyRecord, error) {
	exists, err := s.BatchExists(ctx, batchID)
	if err != nil {
		return nil, err
	}
	if !exists {
		return nil, fmt.Errorf("batch %s does not exist", batchID)
	}

	iterator, err := ctx.GetStub().GetStateByPartialCompositeKey("custody", []string{batchID})
	if err != nil {
		return nil, fmt.Errorf("failed to retrieve custody history: %w", err)
	}
	defer iterator.Close()

	var records []*CustodyRecord
	for iterator.HasNext() {
		entry, err := iterator.Next()
		if err != nil {
			return nil, fmt.Errorf("failed to read custody record: %w", err)
		}
		var record CustodyRecord
		if err := json.Unmarshal(entry.Value, &record); err != nil {
			return nil, fmt.Errorf("failed to decode custody record: %w", err)
		}
		records = append(records, &record)
	}

	sort.Slice(records, func(i, j int) bool {
		return records[i].Timestamp > records[j].Timestamp
	})
	return records, nil
}

func (s *RoutenyllContract) GetAllBatches(
	ctx contractapi.TransactionContextInterface,
) ([]*Batch, error) {
	iterator, err := ctx.GetStub().GetStateByRange("", "")
	if err != nil {
		return nil, fmt.Errorf("failed to retrieve batches: %w", err)
	}
	defer iterator.Close()

	var batches []*Batch
	for iterator.HasNext() {
		entry, err := iterator.Next()
		if err != nil {
			return nil, fmt.Errorf("failed to read ledger entry: %w", err)
		}

		if strings.HasPrefix(entry.Key, string(rune(0))) ||
			strings.HasPrefix(entry.Key, "ORG-") {
			continue
		}

		var batch Batch
		if err := json.Unmarshal(entry.Value, &batch); err != nil {
			return nil, fmt.Errorf("failed to decode batch: %w", err)
		}
		batches = append(batches, &batch)
	}
	return batches, nil
}

// sortCustodyRecordsNewestFirst sorts custody records by newest timestamp first.
func sortCustodyRecordsNewestFirst(records []*CustodyRecord) {
	sort.Slice(records, func(i, j int) bool {
		return records[i].Timestamp > records[j].Timestamp
	})
}
