# Routenyll

**Blockchain-powered food supply-chain traceability.**

Powered by the NyllNetwork | Made with love by Nyll Technologies

Routenyll is a food supply-chain traceability application built using **Hyperledger Fabric**. It demonstrates how permissioned blockchain technology can help track food products as they move between organizations, creating a shared, tamper-evident record of product registration and custody transfers.

**Live Demo:** [routenyll-demo.netlify.app](https://routenyll-demo.netlify.app)  
**GitHub Repository:** [github.com/yonyll-html/routenyll](https://github.com/yonyll-html/routenyll)

---

## Overview

Food supply chains involve multiple organizations, including manufacturers, distributors, and markets. Tracking products across these organizations can be challenging when records are stored in separate systems.

Routenyll explores how blockchain can address this challenge by maintaining a shared ledger of supply-chain transactions.

Organizations can register product batches, transfer custody, and review recorded information. Transactions are submitted to a Hyperledger Fabric network, where the ledger maintains a consistent history of activity.

## Features

- **Batch Registration:** Create product batches with identifying information and product details.
- **Custody Transfers:** Record when responsibility for a batch moves between organizations.
- **Organization Management:** Represent manufacturers, distributors, and markets.
- **Browser-Specific Workspaces:** Keep each browser's organizations, batches, and customers separated within the application.
- **Transaction History:** Review recorded supply-chain activity.
- **Advanced Mode:** Access expanded batch records, inspections, shipments, audit history, and analytics.
- **Permissioned Blockchain:** Use Hyperledger Fabric with two participating organizations.
- **Backend Health Monitoring:** Check application and blockchain connectivity through an API endpoint.

## Technology Stack

| Component | Technology |
|---|---|
| Blockchain | Hyperledger Fabric 2.5.16 |
| Certificate Authority | Hyperledger Fabric CA 1.5.17 |
| Smart Contracts | JavaScript Chaincode |
| Backend | Node.js 22 |
| Frontend | HTML, CSS, JavaScript |
| Containerization | Docker |
| Server | ZimaOS |
| Frontend Hosting | Netlify |
| API Access | Tailscale Funnel |

## Architecture

Routenyll uses a frontend, backend, and permissioned blockchain network.

1. **Frontend:** Provides the interface for interacting with supply-chain records.
2. **Backend:** Handles application requests and communicates with the Fabric network.
3. **Chaincode:** Implements the business logic for registering batches and transferring custody.
4. **Fabric Network:** Validates transactions and maintains the shared ledger across participating organizations.

The production deployment runs the blockchain network and backend on ZimaOS. The frontend is hosted on Netlify and communicates with the backend through an API proxy.

## Blockchain Network

Routenyll uses Hyperledger Fabric, a permissioned blockchain framework.

The network includes:

- Two peer organizations: Org1 and Org2.
- An ordering service.
- A channel named `mychannel`.
- A chaincode package named `routenyll`.
- A shared ledger containing supply-chain transactions.

The backend communicates with the Fabric network to submit transactions and query ledger data.

## Testing and Verification

The application and blockchain infrastructure were tested through several checks:

- Verified that Fabric peer and ordering service containers were running.
- Confirmed that `mychannel` existed.
- Checked that both organizations could access the channel ledger.
- Verified that the `routenyll` chaincode was committed and available.
- Tested batch registration and custody transfers.
- Used the backend health endpoint to verify application and Fabric connectivity.
- Ran the automated backend test suite, with **72 tests passing**.

### Health Endpoint

The backend exposes a health endpoint:

```http
GET /api/health
```

A successful response reports the application's status, Fabric connectivity, batch count, and participating organizations.

## Running the Project

Routenyll was developed and deployed using Docker and Hyperledger Fabric.

### Requirements

- Docker
- Node.js 22
- Hyperledger Fabric 2.5.x binaries and tools
- Hyperledger Fabric CA 1.5.x

### Clone the Repository

```bash
git clone https://github.com/yonyll-html/routenyll.git
cd routenyll
```

The repository contains the application components and deployment configuration. Refer to the relevant project directories and configuration files when setting up the Fabric network and backend.

**Note:** The live deployment uses configured Fabric identities, certificates, and environment-specific settings. These are not included as public credentials in the repository.

## Project Goals

Routenyll was built to explore:

- How permissioned blockchains can be applied to real-world supply chains.
- How smart contracts can enforce consistent transaction rules.
- How multiple organizations can interact with a shared ledger.
- How blockchain infrastructure can be deployed and maintained using containers.
- How frontend and backend services can connect to a distributed application.

## Future Development

Potential areas for further development include:

- Expanding supply-chain workflows.
- Improving inspection and shipment records.
- Adding more participating organizations.
- Improving analytics and transaction visualization.
- Strengthening authentication and access controls.

## Disclaimer

Routenyll is an educational and demonstration project exploring blockchain-based supply-chain traceability. It is not intended to serve as a production food-safety certification or regulatory compliance system.

## License

No license has been specified for this repository. All rights are reserved by the copyright holder. Viewing the public repository does not grant permission to reuse, modify, or distribute its code.
