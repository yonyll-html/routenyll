package chaincode

import "testing"

func TestSortCustodyRecordsNewestFirst(t *testing.T) {
	tests := []struct {
		name     string
		input    []*CustodyRecord
		expected []string
	}{
		{
			name: "unsorted records",
			input: []*CustodyRecord{
				{TransactionID: "tx-old", Timestamp: "2026-12-05T01:53:00Z"},
				{TransactionID: "tx-new", Timestamp: "2026-12-06T21:30:48Z"},
				{TransactionID: "tx-middle", Timestamp: "2026-12-05T01:55:38Z"},
			},
			expected: []string{"tx-new", "tx-middle", "tx-old"},
		},
		{
			name: "already sorted records",
			input: []*CustodyRecord{
				{TransactionID: "tx-new", Timestamp: "2026-12-06T21:30:48Z"},
				{TransactionID: "tx-old", Timestamp: "2026-12-05T01:53:00Z"},
			},
			expected: []string{"tx-new", "tx-old"},
		},
		{
			name: "single record",
			input: []*CustodyRecord{
				{TransactionID: "tx-only", Timestamp: "2026-12-06T21:30:48Z"},
			},
			expected: []string{"tx-only"},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			sortCustodyRecordsNewestFirst(tt.input)

			for i, record := range tt.input {
				if record.TransactionID != tt.expected[i] {
					t.Errorf("position %d: expected %s, got %s",
						i, tt.expected[i], record.TransactionID)
				}
			}
		})
	}
}
