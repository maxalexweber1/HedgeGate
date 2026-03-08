# HedgeGate

`HedgeGate` is an SAP CAP TypeScript project for treasury and FX risk management with Pyth market data integration.

The application is designed to demonstrate how a CAP-based OData service can combine:

- treasury exposure management
- live and historical oracle prices
- mark-to-market calculations
- VaR and correlation analytics
- hedge suggestions
- alert generation
- oracle audit logging

It is based on a treasury/oracle blueprint and is currently structured as a CAP backend with service logic, risk utilities, seed data, and test coverage.

---

## Current Scope

The project currently includes:

- CAP domain model in CDS
- seed data for portfolios, positions, alert rules, and feed registry
- CAP service definition with bound and unbound actions
- TypeScript service implementation
- Pyth MCP client scaffolding
- finance math utilities
- risk engine
- alert manager
- oracle audit logging integration
- unit tests for the main computational modules

Some flows are already implemented as working skeletons, while others are intentionally partial and prepared for the next implementation steps.

---

## Architecture Overview

### Main Layers

#### 1. Data Model
The CDS model defines treasury and oracle entities such as:

- `ExposurePositions`
- `Portfolios`
- `AlertRules`
- `PositionAlerts`
- `OraclePriceLogs`
- `MarketCorrelations`
- `PythFeedRegistry`

#### 2. Service Layer
The CAP service exposes OData entities and actions through `TreasuryService`.

Important actions include:

- `refreshPosition`
- `suggestHedge`
- `getCandlestickData`
- `refreshPortfolio`
- `computeCorrelations`
- `refreshFeedRegistry`
- `quickQuote`

#### 3. Pyth Integration
The backend uses a Pyth client abstraction to consume:

- symbol discovery
- latest prices
- historical prices
- candlestick data

The project is currently built around a Pyth MCP-first approach.

#### 4. Risk & Analytics
The risk layer contains logic for:

- log returns
- volatility
- covariance / correlation
- mark-to-market
- portfolio VaR
- hedge suggestion logic

#### 5. Alerts & Auditability
The application can evaluate alert rules and persist oracle interactions into `OraclePriceLogs`.

---

## Project Structure

```/dev/null/HedgeGate-structure.txt#L1-34
HedgeGate/
├── app/
├── db/
│   ├── schema.cds
│   └── data/
├── srv/
│   ├── treasury-service.cds
│   ├── treasury-service.ts
│   ├── pyth-client.ts
│   ├── risk-engine.ts
│   ├── alert-manager.ts
│   └── lib/
│       ├── finance-math.ts
│       └── pyth-types.ts
├── test/
│   ├── setup.ts
│   ├── finance-math.test.ts
│   ├── risk-engine.test.ts
│   ├── pyth-client.test.ts
│   └── treasury-service.test.ts
├── .env.example
├── package.json
├── tsconfig.json
├── jest.config.ts
├── CAP_PROJECT_GUIDE.md
├── IMPLEMENTATION_PLAN.md
└── PYTH_RESEARCH.md
```

---

## Requirements

You should have the following installed locally:

- Node.js
- npm
- SAP CAP dependencies from `package.json`

Recommended:
- a recent Node.js LTS version
- a valid Pyth Pro token later for live quote features

---

## Environment Variables

Copy the example environment file and adjust values as needed.

```/dev/null/env-example.txt#L1-7
CDS_ENV=development
PYTH_MCP_URL=https://mcp.pyth.network/mcp
PYTH_ACCESS_TOKEN=
DEFAULT_VAR_THRESHOLD=50000
DEFAULT_VOL_THRESHOLD=0.02
```

### Notes

- `PYTH_ACCESS_TOKEN` is required for latest price requests.
- Historical and candlestick-based flows can be developed before a token is available.
- Do not commit real secrets.

---

## Installation

Install dependencies:

```/dev/null/install.sh#L1-1
npm install
```

---

## Run the Project

Start the CAP development server:

```/dev/null/dev.sh#L1-1
npm run dev
```

Or:

```/dev/null/dev-alt.sh#L1-1
cds watch
```

---

## Database Deployment

Deploy the CDS model and seed data to SQLite:

```/dev/null/deploy.sh#L1-1
npm run deploy:sqlite
```

This will create and populate the local development database.

---

## Test Execution

Run all tests:

```/dev/null/test.sh#L1-1
npm test
```

Run tests in watch mode:

```/dev/null/test-watch.sh#L1-1
npm run test:watch
```

---

## Build

Build the CAP project:

```/dev/null/build.sh#L1-1
npm run build
```

---

## Current Pyth Usage Model

The project is built around the following Pyth data flows:

1. **Symbol discovery**
2. **Latest price lookup**
3. **Historical booking rate lookup**
4. **Candlestick retrieval**

### Important Constraints

- latest price needs a token
- symbol format must be exact, e.g. `Forex.EUR/USD`
- timestamps may be in seconds, milliseconds, or microseconds depending on the call path
- prices must be scaled using mantissa + exponent logic

---

## Implemented Domain Flows

### Exposure Creation
When creating a new exposure position:

- the system derives a canonical Pyth symbol
- it attempts to fetch a historical booking rate
- it stores the symbol and feed metadata

### Position Refresh
The refresh flow currently performs:

- latest quote lookup
- mark-to-market update
- P&L recalculation
- persistence of refreshed values
- alert evaluation
- audit logging

### Portfolio Refresh
The portfolio refresh flow currently performs:

- batch mark-to-market across positions
- portfolio exposure aggregation
- portfolio VaR calculation
- alert evaluation
- persistence of refreshed portfolio state

### Correlation Calculation
The correlation action currently:

- collects portfolio symbols
- computes pairwise correlations
- stores results in `MarketCorrelations`

### Hedge Suggestion
The hedge flow currently:

- reads the source position
- loads candidate hedge symbols from the feed registry
- selects the strongest candidate based on correlation

---

## Oracle Audit Logging

Oracle interactions are logged into `OraclePriceLogs`.

Typical logged fields include:

- call type
- symbol
- feed id
- request time
- oracle timestamp
- price
- confidence
- publisher count
- exponent
- raw response payload

This is important for:

- demo transparency
- reproducibility
- auditability
- debugging

---

## Testing Status

The repository already contains tests for:

- finance math utilities
- risk engine logic
- pyth client helper behavior
- treasury service unit-level behavior

The service-level CAP integration tests are still lightweight and can be extended further.

---

## Useful Documentation in This Repository

### `CAP_PROJECT_GUIDE.md`
Contains project-oriented SAP CAP + TypeScript guidance.

### `IMPLEMENTATION_PLAN.md`
Contains the phased implementation plan and design decisions.

### `PYTH_RESEARCH.md`
Contains the collected research notes and integration strategy for Pyth.

---

## Known Limitations

At the current stage, some parts are still intentionally incomplete or simplified:

- some service flows are implemented as working scaffolds rather than full production logic
- service integration tests are not yet comprehensive
- latest-price behavior depends on a real token
- some event payload fields are still generic
- some risk fields are persisted but not yet always recalculated in every path
- Fiori app descriptors and annotations may still require further implementation, depending on the branch state

---

## Recommended Next Steps

Suggested next areas of work:

1. expand CAP integration tests
2. finalize service flows for full end-to-end refresh behavior
3. improve event payload precision
4. add or refine Fiori Elements applications
5. tighten Oracle audit coverage
6. validate real Pyth responses with a valid token
7. finalize demo script and UI polish

---

## Example Development Workflow

A typical local workflow looks like this:

```/dev/null/workflow.txt#L1-6
1. npm install
2. copy .env.example to .env
3. npm run deploy:sqlite
4. npm run dev
5. open the CAP service endpoint
6. run npm test
```

---

## Service Intent

This project is intended as a demo-friendly but structurally serious CAP application that shows how treasury risk workflows can be built around external oracle data.

It favors:

- explicit refresh actions
- typed service logic
- stored computed values for OData/Fiori compatibility
- transparent audit logging
- extensibility toward richer UI and deeper integration tests

---