const { test, mock } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const grpc = require("@grpc/grpc-js");
const fabricGateway = require("@hyperledger/fabric-gateway");
const crypto = require("node:crypto");

const { connectToFabric } = require("../services/fabric");

test("connectToFabric loads credentials and configures the Fabric Gateway", () => {
    const originalEndpoint = process.env.FABRIC_PEER_ENDPOINT;
    const originalAlias = process.env.FABRIC_PEER_HOST_ALIAS;
    const originalMsp = process.env.FABRIC_MSP_ID;

    process.env.FABRIC_PEER_ENDPOINT = "localhost:7051";
    process.env.FABRIC_PEER_HOST_ALIAS = "peer0.org1.example.com";
    process.env.FABRIC_MSP_ID = "Org1MSP";

    const fakeCertificate = Buffer.from("fake-certificate");
    const fakePrivateKey = Buffer.from("fake-private-key");
    const fakeTlsCertificate = Buffer.from("fake-tls-certificate");
    const fakeClient = { name: "fake-grpc-client" };
    const fakeGateway = { name: "fake-fabric-gateway" };
    const fakeSigner = { name: "fake-signer" };
    const fakePrivateKeyObject = { name: "fake-private-key-object" };

    const readFileSync = mock.method(fs, "readFileSync", (filePath) => {
        if (filePath.endsWith("Admin@org1.example.com-cert.pem")) {
            return fakeCertificate;
        }

        if (filePath.endsWith("ca.crt")) {
            return fakeTlsCertificate;
        }

        if (filePath.includes("keystore")) {
            return fakePrivateKey;
        }

        throw new Error(`Unexpected file: ${filePath}`);
    });

    const readDirSync = mock.method(fs, "readdirSync", () => [
        "fake-private-key"
    ]);

    const createPrivateKey = mock.method(
        crypto,
        "createPrivateKey",
        () => fakePrivateKeyObject
    );

    const createSsl = mock.method(
        grpc.credentials,
        "createSsl",
        (certificate) => {
            assert.equal(certificate, fakeTlsCertificate);
            return "fake-tls-credentials";
        }
    );

    const originalClientDescriptor = Object.getOwnPropertyDescriptor(
        grpc,
        "Client"
    );

    let clientConstructorCalls = 0;
    let clientConstructorArguments;

    Object.defineProperty(grpc, "Client", {
        configurable: true,
        value: function (...args) {
            clientConstructorCalls++;
            clientConstructorArguments = args;
            assert.equal(args[0], "localhost:7051");
            return fakeClient;
        }
    });

    const signer = mock.method(
        fabricGateway.signers,
        "newPrivateKeySigner",
        (key) => {
            assert.equal(key, fakePrivateKeyObject);
            return fakeSigner;
        }
    );

    const originalConnectDescriptor = Object.getOwnPropertyDescriptor(
        fabricGateway,
        "connect"
    );

    let gatewayConnectCalls = 0;

    Object.defineProperty(fabricGateway, "connect", {
        configurable: true,
        value: (configuration) => {
            gatewayConnectCalls++;
            assert.equal(configuration.client, fakeClient);
            assert.equal(configuration.identity.mspId, "Org1MSP");
            assert.equal(configuration.identity.credentials, fakeCertificate);
            assert.equal(configuration.signer, fakeSigner);

            return fakeGateway;
        }
    });

    try {
        const gateway = connectToFabric();

        assert.equal(gateway, fakeGateway);

        assert.equal(readFileSync.mock.calls.length, 3);
        assert.equal(readDirSync.mock.calls.length, 1);
        assert.equal(createPrivateKey.mock.calls.length, 1);
        assert.equal(createSsl.mock.calls.length, 1);
        assert.equal(clientConstructorCalls, 1);
        assert.equal(signer.mock.calls.length, 1);
        assert.equal(gatewayConnectCalls, 1);

        const clientOptions = clientConstructorArguments;

        assert.equal(clientOptions[0], "localhost:7051");
        assert.equal(
            clientOptions[2]["grpc.ssl_target_name_override"],
            "peer0.org1.example.com"
        );
        assert.equal(
            clientOptions[2]["grpc.default_authority"],
            "peer0.org1.example.com"
        );
    } finally {
        mock.restoreAll();
        Object.defineProperty(grpc, "Client", originalClientDescriptor);
        Object.defineProperty(fabricGateway, "connect", originalConnectDescriptor);

        if (originalEndpoint === undefined) {
            delete process.env.FABRIC_PEER_ENDPOINT;
        } else {
            process.env.FABRIC_PEER_ENDPOINT = originalEndpoint;
        }

        if (originalAlias === undefined) {
            delete process.env.FABRIC_PEER_HOST_ALIAS;
        } else {
            process.env.FABRIC_PEER_HOST_ALIAS = originalAlias;
        }

        if (originalMsp === undefined) {
            delete process.env.FABRIC_MSP_ID;
        } else {
            process.env.FABRIC_MSP_ID = originalMsp;
        }
    }
});

test("connectToFabric throws when the private key is missing", () => {
    mock.method(fs, "readFileSync", () => Buffer.from("fake-certificate"));
    mock.method(fs, "readdirSync", () => []);

    try {
        assert.throws(
            () => connectToFabric(),
            {
                name: "Error",
                message: "No signing key found for Org1MSP."
            }
        );
    } finally {
        mock.restoreAll();
    }
});

test("connectToFabric throws when the administrator certificate is missing", () => {
    mock.method(fs, "readFileSync", () => {
        throw new Error("Certificate not found");
    });

    try {
        assert.throws(
            () => connectToFabric(),
            /Certificate not found/
        );
    } finally {
        mock.restoreAll();
    }
});

test("connectToFabric throws when the TLS certificate is missing", () => {
    mock.method(fs, "readFileSync", (filePath) => {
        if (filePath.endsWith("ca.crt")) {
            throw new Error("TLS certificate not found");
        }

        return Buffer.from("fake-certificate");
    });

    mock.method(fs, "readdirSync", () => [
        "fake-private-key"
    ]);

    try {
        assert.throws(
            () => connectToFabric(),
            /TLS certificate not found/
        );
    } finally {
        mock.restoreAll();
    }
});


test("connectToFabric throws when the Fabric Gateway connection fails", () => {
    const originalEndpoint = process.env.FABRIC_PEER_ENDPOINT;
    const originalAlias = process.env.FABRIC_PEER_HOST_ALIAS;
    const originalMsp = process.env.FABRIC_MSP_ID;

    process.env.FABRIC_PEER_ENDPOINT = "localhost:7051";
    process.env.FABRIC_PEER_HOST_ALIAS = "peer0.org1.example.com";
    process.env.FABRIC_MSP_ID = "Org1MSP";

    const originalClientDescriptor = Object.getOwnPropertyDescriptor(
        grpc,
        "Client"
    );

    const originalConnectDescriptor = Object.getOwnPropertyDescriptor(
        fabricGateway,
        "connect"
    );

    mock.method(fs, "readFileSync", () => Buffer.from("fake-certificate"));
    mock.method(fs, "readdirSync", () => ["fake-private-key"]);
    mock.method(crypto, "createPrivateKey", () => ({ fake: true }));
    mock.method(
        grpc.credentials,
        "createSsl",
        () => "fake-tls-credentials"
    );
    mock.method(
        fabricGateway.signers,
        "newPrivateKeySigner",
        () => ({ fake: true })
    );

    Object.defineProperty(grpc, "Client", {
        configurable: true,
        value: function () { return { fake: true }; }
    });

    Object.defineProperty(fabricGateway, "connect", {
        configurable: true,
        value: () => {
            throw new Error("Fabric Gateway connection failed");
        }
    });

    try {
        assert.throws(
            () => connectToFabric(),
            /Fabric Gateway connection failed/
        );
    } finally {
        mock.restoreAll();

        Object.defineProperty(grpc, "Client", originalClientDescriptor);
        Object.defineProperty(
            fabricGateway,
            "connect",
            originalConnectDescriptor
        );

        if (originalEndpoint === undefined) {
            delete process.env.FABRIC_PEER_ENDPOINT;
        } else {
            process.env.FABRIC_PEER_ENDPOINT = originalEndpoint;
        }

        if (originalAlias === undefined) {
            delete process.env.FABRIC_PEER_HOST_ALIAS;
        } else {
            process.env.FABRIC_PEER_HOST_ALIAS = originalAlias;
        }

        if (originalMsp === undefined) {
            delete process.env.FABRIC_MSP_ID;
        } else {
            process.env.FABRIC_MSP_ID = originalMsp;
        }
    }
});
