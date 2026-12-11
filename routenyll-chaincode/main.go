package main

import (
	"log"
	"os"

	"github.com/hyperledger/fabric-chaincode-go/v2/shim"
	"github.com/hyperledger/fabric-contract-api-go/v2/contractapi"
	"github.com/routenyll/routenyll-chaincode/chaincode"
)

func main() {
	ccid := os.Getenv("CHAINCODE_ID")
	address := os.Getenv("CHAINCODE_SERVER_ADDRESS")

	if ccid == "" || address == "" {
		log.Fatal("CHAINCODE_ID and CHAINCODE_SERVER_ADDRESS must be set")
	}

	routenyllChaincode, err := contractapi.NewChaincode(
		&chaincode.RoutenyllContract{},
	)
	if err != nil {
		log.Fatalf("Error creating Routenyll chaincode: %v", err)
	}

	server := &shim.ChaincodeServer{
		CCID:     ccid,
		Address:  address,
		CC:       routenyllChaincode,
		TLSProps: shim.TLSProperties{Disabled: true},
	}

	if err := server.Start(); err != nil {
		log.Fatalf("Error starting Routenyll chaincode server: %v", err)
	}
}
