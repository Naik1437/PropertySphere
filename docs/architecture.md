# Architecture

```mermaid
flowchart LR
  Browser --> Next[Next.js role portals]
  Next --> Express[Express REST API]
  Express --> Prisma
  Prisma --> Postgres[(PostgreSQL)]
  Analytics[FastAPI portfolio calculations]
```

Express owns rental state. FastAPI accepts portfolio aggregates and calculates indicators. Connecting portfolio data to FastAPI remains pending. The lease range uses an inclusive start and exclusive end. A PostgreSQL exclusion constraint protects active lease dates during concurrent activation. The approval and activation routes use separate transactions.

```mermaid
erDiagram
  ACCOUNT ||--o{ PROPERTY : owns
  PROPERTY ||--o{ UNIT : contains
  UNIT ||--o{ APPLICATION : receives
  ACCOUNT ||--o{ APPLICATION : files
  UNIT ||--o{ LEASE : allocated
  APPLICATION o|--o| LEASE : produces
  LEASE ||--o{ INVOICE : schedules
  LEASE ||--o{ DOCUMENT : contains
  LEASE ||--o{ MAINTENANCE : concerns
```
