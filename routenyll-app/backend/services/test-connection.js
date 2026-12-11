require("dotenv").config();

const { connectToFabric } = require("./fabric");

async function main() {
    let gateway;

    try {
        gateway = connectToFabric();

        const network = gateway.getNetwork(process.env.FABRIC_CHANNEL);
        const contract = network.getContract(process.env.FABRIC_CHAINCODE);

        const result = await contract.evaluateTransaction(
            "ReadBatch",
            "BATCH-003"
        );

        const response = Buffer.from(result).toString("utf8");

        console.log("Fabric Gateway: CONNECTED");
        console.log("ReadBatch: EXECUTED");
        console.log("Response length:", response.length);
        console.log("Raw response:", JSON.stringify(response));

        try {
            console.log("Parsed response:", JSON.parse(response));
        } catch {
            console.log("Response is not valid JSON.");
        }
    } catch (error) {
        console.error("Fabric test failed:", error.message);
        process.exitCode = 1;
    } finally {
        if (gateway) gateway.close();
    }
}

main();
