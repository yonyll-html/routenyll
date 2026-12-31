const fs = require("fs");
const path = require("path");
const grpc = require("@grpc/grpc-js");
const fabricGateway = require("@hyperledger/fabric-gateway");
const crypto = require("crypto");

const testNetwork = path.resolve(__dirname, "../../../fabric-samples/test-network");

const organizations = {
    Org1MSP: {
        domain: "org1.example.com",
        peerEndpoint: process.env.FABRIC_PEER_ENDPOINT || "localhost:7051",
        peerHostAlias: process.env.FABRIC_PEER_HOST_ALIAS || "peer0.org1.example.com"
    },
    Org2MSP: {
        domain: "org2.example.com",
        peerEndpoint: process.env.FABRIC_ORG2_PEER_ENDPOINT || "localhost:9051",
        peerHostAlias: "peer0.org2.example.com"
    }
};

function connectToFabric(mspId = process.env.FABRIC_MSP_ID || "Org1MSP") {
    const organization = organizations[mspId];

    if (!organization) {
        throw new Error("Unsupported Fabric organization.");
    }

    const userMspDirectory = path.join(
        testNetwork,
        "organizations",
        "peerOrganizations",
        organization.domain,
        "users",
        `Admin@${organization.domain}`,
        "msp"
    );

    const peerTlsDirectory = path.join(
        testNetwork,
        "organizations",
        "peerOrganizations",
        organization.domain,
        "peers",
        `peer0.${organization.domain}`,
        "tls"
    );

    const credentials = fs.readFileSync(
        path.join(
            userMspDirectory,
            "signcerts",
            `Admin@${organization.domain}-cert.pem`
        )
    );

    const privateKeyDirectory = path.join(userMspDirectory, "keystore");
    const privateKeyFile = fs.readdirSync(privateKeyDirectory)[0];

    if (!privateKeyFile) {
        throw new Error(`No signing key found for ${mspId}.`);
    }

    const privateKeyPem = fs.readFileSync(
        path.join(privateKeyDirectory, privateKeyFile)
    );

    const tlsRootCert = fs.readFileSync(
        path.join(peerTlsDirectory, "ca.crt")
    );

    const client = new grpc.Client(
        organization.peerEndpoint,
        grpc.credentials.createSsl(tlsRootCert),
        {
            "grpc.ssl_target_name_override": organization.peerHostAlias,
            "grpc.default_authority": organization.peerHostAlias
        }
    );

    return fabricGateway.connect({
        client,
        identity: {
            mspId,
            credentials
        },
        signer: fabricGateway.signers.newPrivateKeySigner(
            crypto.createPrivateKey(privateKeyPem)
        )
    });
}

module.exports = { connectToFabric };
