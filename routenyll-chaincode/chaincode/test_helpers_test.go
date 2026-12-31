package chaincode

import (
	"crypto/x509"
	"sort"
	"strings"
	"time"

	"github.com/hyperledger/fabric-chaincode-go/v2/pkg/cid"
	"github.com/hyperledger/fabric-chaincode-go/v2/shim"
	"github.com/hyperledger/fabric-contract-api-go/v2/contractapi"
	"github.com/hyperledger/fabric-protos-go-apiv2/ledger/queryresult"
	"github.com/hyperledger/fabric-protos-go-apiv2/peer"
	"google.golang.org/protobuf/types/known/timestamppb"
)

type testMockStub struct {
	shim.ChaincodeStubInterface
	state     map[string][]byte
	txID      string
	timestamp *timestamppb.Timestamp
}

func newTestMockStub() *testMockStub {
	return &testMockStub{
		state:     make(map[string][]byte),
		txID:      "test-transaction",
		timestamp: timestamppb.New(time.Date(2026, 12, 16, 12, 0, 0, 0, time.UTC)),
	}
}

func (s *testMockStub) GetState(key string) ([]byte, error) {
	value, ok := s.state[key]
	if !ok {
		return nil, nil
	}
	return append([]byte(nil), value...), nil
}

func (s *testMockStub) PutState(key string, value []byte) error {
	s.state[key] = append([]byte(nil), value...)
	return nil
}

func (s *testMockStub) GetTxTimestamp() (*timestamppb.Timestamp, error) {
	return s.timestamp, nil
}

func (s *testMockStub) GetTxID() string {
	return s.txID
}

func (s *testMockStub) CreateCompositeKey(objectType string, attributes []string) (string, error) {
	var builder strings.Builder
	builder.WriteByte(0)
	builder.WriteString(objectType)
	builder.WriteByte(0)

	for _, attribute := range attributes {
		builder.WriteString(attribute)
		builder.WriteByte(0)
	}

	return builder.String(), nil
}

func (s *testMockStub) GetStateByRange(startKey, endKey string) (shim.StateQueryIteratorInterface, error) {
	var entries []*queryresult.KV

	for key, value := range s.state {
		if startKey != "" && key < startKey {
			continue
		}
		if endKey != "" && key >= endKey {
			continue
		}
		entries = append(entries, &queryresult.KV{
			Key:   key,
			Value: append([]byte(nil), value...),
		})
	}

	sort.Slice(entries, func(i, j int) bool {
		return entries[i].Key < entries[j].Key
	})

	return &testStateIterator{entries: entries}, nil
}

func (s *testMockStub) GetStateByPartialCompositeKey(objectType string, attributes []string) (shim.StateQueryIteratorInterface, error) {
	prefix, err := s.CreateCompositeKey(objectType, attributes)
	if err != nil {
		return nil, err
	}

	var entries []*queryresult.KV
	for key, value := range s.state {
		if strings.HasPrefix(key, prefix) {
			entries = append(entries, &queryresult.KV{
				Key:   key,
				Value: append([]byte(nil), value...),
			})
		}
	}

	sort.Slice(entries, func(i, j int) bool {
		return entries[i].Key < entries[j].Key
	})

	return &testStateIterator{entries: entries}, nil
}

type testStateIterator struct {
	entries []*queryresult.KV
	index   int
}

func (i *testStateIterator) HasNext() bool {
	return i.index < len(i.entries)
}

func (i *testStateIterator) Next() (*queryresult.KV, error) {
	if !i.HasNext() {
		return nil, nil
	}
	entry := i.entries[i.index]
	i.index++
	return entry, nil
}

func (i *testStateIterator) Close() error {
	return nil
}

type testIdentity struct {
	mspID string
}

func (i *testIdentity) GetID() (string, error) {
	return "test-client", nil
}

func (i *testIdentity) GetMSPID() (string, error) {
	return i.mspID, nil
}

func (i *testIdentity) GetAttributeValue(string) (string, bool, error) {
	return "", false, nil
}

func (i *testIdentity) AssertAttributeValue(string, string) error {
	return nil
}

func (i *testIdentity) GetX509Certificate() (*x509.Certificate, error) {
	return nil, nil
}

type testTransactionContext struct {
	contractapi.TransactionContextInterface
	stub     shim.ChaincodeStubInterface
	identity cid.ClientIdentity
}

func (c *testTransactionContext) GetStub() shim.ChaincodeStubInterface {
	return c.stub
}

func (c *testTransactionContext) GetClientIdentity() cid.ClientIdentity {
	return c.identity
}

func newTestContext(mspID string) (*testTransactionContext, *testMockStub) {
	stub := newTestMockStub()
	ctx := &testTransactionContext{
		stub:     stub,
		identity: &testIdentity{mspID: mspID},
	}
	return ctx, stub
}

func seedTestOrganization(stub *testMockStub, id, name, orgType string) {
	stub.state["ORG-"+id] = []byte(
		`{"id":"` + id + `","name":"` + name + `","country":"US","orgType":"` + orgType + `"}`,
	)
}

// Compile-time checks ensure the mocks satisfy the Fabric interfaces.
var _ shim.ChaincodeStubInterface = (*testMockStub)(nil)
var _ shim.StateQueryIteratorInterface = (*testStateIterator)(nil)
var _ cid.ClientIdentity = (*testIdentity)(nil)
var _ contractapi.TransactionContextInterface = (*testTransactionContext)(nil)

// Keep this import referenced for interface compatibility with Fabric v2.
var _ = peer.Response{}
