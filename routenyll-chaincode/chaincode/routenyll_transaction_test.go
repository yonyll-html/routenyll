package chaincode

import (
	"encoding/json"
	"testing"
)

func TestRegisterBatch(t *testing.T) {
	contract := new(RoutenyllContract)
	ctx, stub := newTestContext("Org1MSP")
	seedTestOrganization(stub, "MFG-001", "Test Manufacturer", "Manufacturer")

	err := contract.RegisterBatch(ctx, "BATCH-TEST-001", "Apples", "MFG-001", "Maryland")
	if err != nil {
		t.Fatalf("RegisterBatch returned unexpected error: %v", err)
	}

	batchJSON, err := stub.GetState("BATCH-TEST-001")
	if err != nil {
		t.Fatalf("could not read registered batch: %v", err)
	}
	if len(batchJSON) == 0 {
		t.Fatal("expected registered batch to be stored")
	}

	batch, err := contract.ReadBatch(ctx, "BATCH-TEST-001")
	if err != nil {
		t.Fatalf("ReadBatch returned unexpected error: %v", err)
	}
	if batch.BatchID != "BATCH-TEST-001" {
		t.Errorf("expected batch ID BATCH-TEST-001, got %q", batch.BatchID)
	}
	if batch.ProductName != "Apples" {
		t.Errorf("expected product Apples, got %q", batch.ProductName)
	}
}

func TestRegisterBatchRejectsUnauthorizedMSP(t *testing.T) {
	contract := new(RoutenyllContract)
	ctx, stub := newTestContext("UnauthorizedMSP")
	seedTestOrganization(stub, "MFG-001", "Test Manufacturer", "Manufacturer")

	err := contract.RegisterBatch(ctx, "BATCH-UNAUTHORIZED", "Apples", "MFG-001", "Maryland")
	if err == nil {
		t.Fatal("expected RegisterBatch to reject an unauthorized MSP")
	}

	if _, exists := stub.state["BATCH-UNAUTHORIZED"]; exists {
		t.Fatal("unauthorized registration unexpectedly wrote a batch")
	}
}

func TestTransferCustodyAndHistory(t *testing.T) {
	contract := new(RoutenyllContract)
	ctx, stub := newTestContext("Org1MSP")

	seedTestOrganization(stub, "MFG-001", "Test Manufacturer", "Manufacturer")
	seedTestOrganization(stub, "DIST-001", "Test Distributor", "Distributor")

	err := contract.RegisterBatch(ctx, "BATCH-TRANSFER-001", "Apples", "MFG-001", "Maryland")
	if err != nil {
		t.Fatalf("RegisterBatch returned unexpected error: %v", err)
	}

	err = contract.TransferCustody(ctx, "BATCH-TRANSFER-001", "DIST-001", "Test transfer")
	if err != nil {
		t.Fatalf("TransferCustody returned unexpected error: %v", err)
	}

	batch, err := contract.ReadBatch(ctx, "BATCH-TRANSFER-001")
	if err != nil {
		t.Fatalf("ReadBatch returned unexpected error: %v", err)
	}
	if batch.CurrentCustodianOrgID != "DIST-001" {
		t.Errorf("expected current business custodian DIST-001, got %q", batch.CurrentCustodianOrgID)
	}

	history, err := contract.GetBatchHistory(ctx, "BATCH-TRANSFER-001")
	if err != nil {
		t.Fatalf("GetBatchHistory returned unexpected error: %v", err)
	}
	if len(history) != 1 {
		t.Fatalf("expected 1 custody record, got %d", len(history))
	}
	if history[0].TransactionID != stub.txID {
		t.Errorf("expected transaction ID %q, got %q", stub.txID, history[0].TransactionID)
	}
}

func TestUpsertOrganization(t *testing.T) {
	contract := new(RoutenyllContract)
	ctx, stub := newTestContext("Org1MSP")

	input := `{"id":" MFG-100 ","name":" Example Farms ","country":" US ","orgType":"Manufacturer"}`

	if err := contract.UpsertOrganization(ctx, input); err != nil {
		t.Fatalf("UpsertOrganization returned unexpected error: %v", err)
	}

	org, err := contract.ReadOrganization(ctx, "MFG-100")
	if err != nil {
		t.Fatalf("ReadOrganization returned unexpected error: %v", err)
	}

	if org.Name != "Example Farms" || org.Country != "US" {
		t.Fatalf("organization fields were not trimmed: %+v", org)
	}

	if org.CreatedAt == "" || org.UpdatedAt == "" {
		t.Fatal("organization timestamps were not set")
	}

	originalCreatedAt := org.CreatedAt

	update := `{"id":"MFG-100","name":"Example Farms Updated","country":"Canada","orgType":"Manufacturer"}`

	if err := contract.UpsertOrganization(ctx, update); err != nil {
		t.Fatalf("organization update failed: %v", err)
	}

	updated, err := contract.ReadOrganization(ctx, "MFG-100")
	if err != nil {
		t.Fatalf("ReadOrganization after update failed: %v", err)
	}

	if updated.CreatedAt != originalCreatedAt {
		t.Fatal("updating organization changed CreatedAt")
	}

	if updated.Name != "Example Farms Updated" {
		t.Fatalf("organization name was not updated: %s", updated.Name)
	}

	if len(stub.state) == 0 {
		t.Fatal("organization was not stored")
	}
}

func TestUpsertOrganizationRejectsInvalidInput(t *testing.T) {
	contract := new(RoutenyllContract)

	tests := []struct {
		name  string
		input string
	}{
		{"invalid JSON", `{invalid`},
		{"missing ID", `{"name":"Example","orgType":"Manufacturer"}`},
		{"missing name", `{"id":"MFG-101","orgType":"Manufacturer"}`},
		{"invalid organization type", `{"id":"MFG-101","name":"Example","orgType":"Supplier"}`},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			ctx, _ := newTestContext("Org1MSP")

			if err := contract.UpsertOrganization(ctx, test.input); err == nil {
				t.Fatal("expected UpsertOrganization to reject invalid input")
			}
		})
	}
}

func TestUpsertOrganizationRejectsDuplicateName(t *testing.T) {
	contract := new(RoutenyllContract)
	ctx, stub := newTestContext("Org1MSP")

	seedTestOrganization(stub, "MFG-101", "Example Farms", "Manufacturer")

	input := `{"id":"MFG-102","name":" example farms ","country":"US","orgType":"Manufacturer"}`

	if err := contract.UpsertOrganization(ctx, input); err == nil {
		t.Fatal("expected duplicate organization name to be rejected")
	}
}

func TestGetAllOrganizations(t *testing.T) {
	contract := new(RoutenyllContract)
	ctx, stub := newTestContext("Org1MSP")

	seedTestOrganization(stub, "MFG-101", "Example Farms", "Manufacturer")
	seedTestOrganization(stub, "DIST-101", "Example Distribution", "Distributor")

	organizations, err := contract.GetAllOrganizations(ctx)
	if err != nil {
		t.Fatalf("GetAllOrganizations returned unexpected error: %v", err)
	}

	if len(organizations) != 2 {
		t.Fatalf("expected 2 organizations, got %d", len(organizations))
	}
}

func TestGetAllBatches(t *testing.T) {
	contract := new(RoutenyllContract)
	ctx, stub := newTestContext("Org1MSP")

	seedTestOrganization(stub, "MFG-101", "Example Farms", "Manufacturer")

	batch1 := Batch{
		BatchID:          "BATCH-001",
		ProductName:      "Apples",
		OriginOrgID:      "MFG-101",
		OriginOrgName:    "Example Farms",
		CurrentCustodian: "Org1MSP",
		Status:           "REGISTERED",
	}

	batch2 := Batch{
		BatchID:          "BATCH-002",
		ProductName:      "Oranges",
		OriginOrgID:      "MFG-101",
		OriginOrgName:    "Example Farms",
		CurrentCustodian: "Org1MSP",
		Status:           "REGISTERED",
	}

	for _, batch := range []Batch{batch1, batch2} {
		data, err := json.Marshal(batch)
		if err != nil {
			t.Fatal(err)
		}
		stub.state[batch.BatchID] = data
	}

	// Fabric composite keys must not be returned as batches.
	stub.state["\x00custody\x00BATCH-001\x00TX-001\x00"] = []byte(`{}`)

	batches, err := contract.GetAllBatches(ctx)
	if err != nil {
		t.Fatalf("GetAllBatches returned unexpected error: %v", err)
	}

	if len(batches) != 2 {
		t.Fatalf("expected 2 batches, got %d", len(batches))
	}

	if batches[0].BatchID != "BATCH-001" || batches[1].BatchID != "BATCH-002" {
		t.Fatalf("unexpected batches returned: %+v", batches)
	}
}

func TestGetAllBatchesEmpty(t *testing.T) {
	contract := new(RoutenyllContract)
	ctx, _ := newTestContext("Org1MSP")

	batches, err := contract.GetAllBatches(ctx)
	if err != nil {
		t.Fatalf("GetAllBatches returned unexpected error: %v", err)
	}

	if len(batches) != 0 {
		t.Fatalf("expected no batches, got %d", len(batches))
	}
}

func TestRegisterBatchRejectsInvalidInput(t *testing.T) {
	contract := new(RoutenyllContract)

	tests := []struct {
		name    string
		batchID string
		product string
		orgID   string
		origin  string
	}{
		{"missing batch ID", "", "Apples", "MFG-001", "Maryland"},
		{"missing product", "BATCH-101", "", "MFG-001", "Maryland"},
		{"missing organization", "BATCH-101", "Apples", "", "Maryland"},
		{"missing origin", "BATCH-101", "Apples", "MFG-001", ""},
		{"reserved organization prefix", "ORG-BATCH-101", "Apples", "MFG-001", "Maryland"},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			ctx, stub := newTestContext("Org1MSP")
			seedTestOrganization(stub, "MFG-001", "Test Manufacturer", "Manufacturer")

			err := contract.RegisterBatch(ctx, test.batchID, test.product, test.orgID, test.origin)
			if err == nil {
				t.Fatal("expected invalid registration to be rejected")
			}
		})
	}
}

func TestRegisterBatchRejectsDuplicateID(t *testing.T) {
	contract := new(RoutenyllContract)
	ctx, stub := newTestContext("Org1MSP")

	seedTestOrganization(stub, "MFG-001", "Test Manufacturer", "Manufacturer")

	if err := contract.RegisterBatch(ctx, "BATCH-DUP", "Apples", "MFG-001", "Maryland"); err != nil {
		t.Fatal(err)
	}

	err := contract.RegisterBatch(ctx, "BATCH-DUP", "Oranges", "MFG-001", "Florida")
	if err == nil {
		t.Fatal("expected duplicate batch ID to be rejected")
	}
}

func TestRegisterBatchRejectsNonManufacturer(t *testing.T) {
	contract := new(RoutenyllContract)
	ctx, stub := newTestContext("Org1MSP")

	seedTestOrganization(stub, "DIST-001", "Test Distributor", "Distributor")

	err := contract.RegisterBatch(ctx, "BATCH-102", "Apples", "DIST-001", "Maryland")
	if err == nil {
		t.Fatal("expected distributor registration to be rejected")
	}
}

func TestRegisterBatchRejectsMissingOrganization(t *testing.T) {
	contract := new(RoutenyllContract)
	ctx, _ := newTestContext("Org1MSP")

	err := contract.RegisterBatch(ctx, "BATCH-103", "Apples", "MISSING-001", "Maryland")
	if err == nil {
		t.Fatal("expected nonexistent manufacturer to be rejected")
	}
}

func TestTransferCustodyRejectsInvalidRequests(t *testing.T) {
	tests := []struct {
		name      string
		msp       string
		batchID   string
		recipient string
	}{
		{"missing batch", "Org1MSP", "BATCH-MISSING", "DIST-001"},
		{"unauthorized MSP", "Org3MSP", "BATCH-001", "DIST-001"},
		{"missing recipient", "Org1MSP", "BATCH-001", "DIST-MISSING"},
		{"same recipient", "Org1MSP", "BATCH-001", "MFG-001"},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			contract := new(RoutenyllContract)
			ctx, stub := newTestContext(test.msp)

			seedTestOrganization(stub, "MFG-001", "Test Manufacturer", "Manufacturer")
			seedTestOrganization(stub, "DIST-001", "Test Distributor", "Distributor")

			if test.batchID == "BATCH-001" {
				batch := Batch{
					BatchID:               "BATCH-001",
					ProductName:           "Apples",
					CurrentCustodian:      "Org1MSP",
					CurrentCustodianOrgID: "MFG-001",
				}
				data, err := json.Marshal(batch)
				if err != nil {
					t.Fatal(err)
				}
				stub.state["BATCH-001"] = data
			}

			err := contract.TransferCustody(ctx, test.batchID, test.recipient, "Test")
			if err == nil {
				t.Fatal("expected invalid transfer to be rejected")
			}
		})
	}
}

func TestGetBatchHistoryEmpty(t *testing.T) {
	contract := new(RoutenyllContract)
	ctx, stub := newTestContext("Org1MSP")

	batch := Batch{
		BatchID:          "BATCH-HISTORY-EMPTY",
		ProductName:      "Apples",
		CurrentCustodian: "Org1MSP",
	}
	data, err := json.Marshal(batch)
	if err != nil {
		t.Fatal(err)
	}
	stub.state[batch.BatchID] = data

	history, err := contract.GetBatchHistory(ctx, batch.BatchID)
	if err != nil {
		t.Fatalf("GetBatchHistory returned unexpected error: %v", err)
	}
	if len(history) != 0 {
		t.Fatalf("expected empty history, got %d records", len(history))
	}
}

func TestGetBatchHistoryRejectsMissingBatch(t *testing.T) {
	contract := new(RoutenyllContract)
	ctx, _ := newTestContext("Org1MSP")

	history, err := contract.GetBatchHistory(ctx, "BATCH-NONEXISTENT")
	if err == nil {
		t.Fatal("expected missing batch to return an error")
	}
	if history != nil {
		t.Fatal("expected nil history for missing batch")
	}
}
