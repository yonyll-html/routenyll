const fs = require("fs");
const path = require("path");
const grpc = require("@grpc/grpc-js");
const fabricGateway = require("@hyperledger/fabric-gateway");
const crypto = require("crypto");

const testNetwork = path.resolve(__dirname, "../../../fabric-samples/test-network");

const identityDirectory = path.join(
    testNetwork,
    "organizations/peerOrganizations/org1.example.com/users/Admin@org1.example.com/msp"
);

const peerTlsDirectory = path.join(
    testNetwork,
    "organizations/peerOrganizations/org1.example.com/peers/peer0.org1.example.com/tls"
);

function connectToFabric() {
    const credentials = fs.readFileSync(
        path.join(identityDirectory, "signcerts/Admin@org1.example.com-cert.pem")
    );

    const privateKeyFile = fs.readdirSync(
        path.join(identityDirectory, "keystore")
    )[0];

    const privateKeyPem = fs.readFileSync(
        path.join(identityDirectory, "keystore", privateKeyFile)
    );

    const tlsRootCert = fs.readFileSync(
        path.join(peerTlsDirectory, "ca.crt")
    );

    const client = new grpc.Client(
        process.env.FABRIC_PEER_ENDPOINT,
        grpc.credentials.createSsl(tlsRootCert),
        {
            "grpc.ssl_target_name_override": process.env.FABRIC_PEER_HOST_ALIAS,
            "grpc.default_authority": process.env.FABRIC_PEER_HOST_ALIAS
        }
    );

    const gateway = fabricGateway.connect({
        client,
        identity: {
            mspId: process.env.FABRIC_MSP_ID,
            credentials
        },
        signer: fabricGateway.signers.newPrivateKeySigner(
            crypto.createPrivateKey(privateKeyPem)
        )
    });

    return gateway;
}

module.exports = { connectToFabric };
