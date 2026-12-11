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

type Batch struct {
	BatchID          string `json:"batchId"`
	ProductName      string `json:"productName"`
	Manufacturer     string `json:"manufacturer"`
	CurrentCustodian string `json:"currentCustodian"`
	Origin           string `json:"origin"`
	Status           string `json:"status"`
	CreatedAt        string `json:"createdAt"`
}

type CustodyRecord struct {
	BatchID          string `json:"batchId"`
	FromOrganization string `json:"fromOrganization"`
	ToOrganization   string `json:"toOrganization"`
	Timestamp        string `json:"timestamp"`
	TransactionID    string `json:"transactionId"`
	Notes            string `json:"notes"`
}

// RegisterBatch registers a new product batch.
func (s *RoutenyllContract) RegisterBatch(
	ctx contractapi.TransactionContextInterface,
	batchID string,
	productName string,
	origin string,
) error {
	if batchID == "" || productName == "" || origin == "" {
		return fmt.Errorf("batch ID, product name, and origin are required")
	}

	existingBatch, err := ctx.GetStub().GetState(batchID)
	if err != nil {
		return fmt.Errorf("failed to read ledger: %w", err)
	}
	if existingBatch != nil {
		return fmt.Errorf("batch %s already exists", batchID)
	}

	clientMSP, err := ctx.GetClientIdentity().GetMSPID()
	if err != nil {
		return fmt.Errorf("failed to identify registering organization: %w", err)
	}

	if clientMSP != "Org1MSP" {
		return fmt.Errorf("only the manufacturer organization can register batches")
	}

	timestamp, err := ctx.GetStub().GetTxTimestamp()
	if err != nil {
		return fmt.Errorf("failed to get transaction timestamp: %w", err)
	}

	batch := Batch{
		BatchID:          batchID,
		ProductName:      productName,
		Manufacturer:     clientMSP,
		CurrentCustodian: clientMSP,
		Origin:           origin,
		Status:           "REGISTERED",
		CreatedAt:        timestamp.AsTime().UTC().Format("2006-01-02T15:04:05Z"),
	}

	batchJSON, err := json.Marshal(batch)
	if err != nil {
		return fmt.Errorf("failed to serialize batch: %w", err)
	}

	return ctx.GetStub().PutState(batchID, batchJSON)
}

// ReadBatch retrieves a batch from the ledger.
func (s *RoutenyllContract) ReadBatch(
	ctx contractapi.TransactionContextInterface,
	batchID string,
) (*Batch, error) {
	batchJSON, err := ctx.GetStub().GetState(batchID)
	if err != nil {
		return nil, fmt.Errorf("failed to read batch: %w", err)
	}

	if batchJSON == nil {
		return nil, fmt.Errorf("batch %s does not exist", batchID)
	}

	var batch Batch
	err = json.Unmarshal(batchJSON, &batch)
	if err != nil {
		return nil, fmt.Errorf("failed to deserialize batch: %w", err)
	}

	return &batch, nil
}

// BatchExists checks whether a batch exists on the ledger.
func (s *RoutenyllContract) BatchExists(
	ctx contractapi.TransactionContextInterface,
	batchID string,
) (bool, error) {
	batchJSON, err := ctx.GetStub().GetState(batchID)
	if err != nil {
		return false, fmt.Errorf("failed to check batch: %w", err)
	}

	return batchJSON != nil, nil
}

// TransferCustody transfers a batch to another organization.
func (s *RoutenyllContract) TransferCustody(
	ctx contractapi.TransactionContextInterface,
	batchID string,
	newCustodian string,
	notes string,
) error {
	if newCustodian == "" {
		return fmt.Errorf("new custodian is required")
	}

	batch, err := s.ReadBatch(ctx, batchID)
	if err != nil {
		return err
	}

	clientMSP, err := ctx.GetClientIdentity().GetMSPID()
	if err != nil {
		return fmt.Errorf("failed to identify organization: %w", err)
	}

	if batch.CurrentCustodian != clientMSP {
		return fmt.Errorf("only the current custodian can transfer this batch")
	}

	if newCustodian != "Org1MSP" && newCustodian != "Org2MSP" {
		return fmt.Errorf("receiving organization is not recognized")
	}

	if newCustodian == clientMSP {
		return fmt.Errorf("batch is already held by this organization")
	}

	timestamp, err := ctx.GetStub().GetTxTimestamp()
	if err != nil {
		return fmt.Errorf("failed to get transaction timestamp: %w", err)
	}

	record := CustodyRecord{
		BatchID:          batchID,
		FromOrganization: clientMSP,
		ToOrganization:   newCustodian,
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

	err = ctx.GetStub().PutState(historyKey, recordJSON)
	if err != nil {
		return fmt.Errorf("failed to save custody record: %w", err)
	}

	batch.CurrentCustodian = newCustodian

	batchJSON, err := json.Marshal(batch)
	if err != nil {
		return fmt.Errorf("failed to serialize updated batch: %w", err)
	}

	return ctx.GetStub().PutState(batchID, batchJSON)
}

// GetBatchHistory returns all custody transfers for a batch.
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

	iterator, err := ctx.GetStub().GetStateByPartialCompositeKey(
		"custody",
		[]string{batchID},
	)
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

	sortCustodyRecordsNewestFirst(records)

	return records, nil
}

// sortCustodyRecordsNewestFirst sorts custody records by descending timestamp.
func sortCustodyRecordsNewestFirst(records []*CustodyRecord) {
	sort.Slice(records, func(i, j int) bool {
		return records[i].Timestamp > records[j].Timestamp
	})
}

// GetAllBatches returns all registered batches.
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

		// Composite keys begin with a null byte.
		if strings.HasPrefix(entry.Key, string(rune(0))) {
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
