# Repo audit: FinMatrix-Admin-App (super-admin mobile app, e-invoicing Phase 1)

Branch `feature/einvoicing-pk-ksa` from `origin/main` at `81732ce` (12 Dec 2026). Backend plans: `FinMatrix-Backend/docs/einv/`.

## Stack

| Area | What is there | Where |
|---|---|---|
| Runtime | Expo 54 / React Native, TypeScript, Jest | `package.json`, `app.json` |
| Navigation | Super-admin stack: dashboard, company management, subscription plans, payment submissions, analytics, launch queues, settings | `src/screens/SuperAdmin/*`, `src/navigators/*` |
| State | Redux slice for super-admin data | `src/screens/SuperAdmin/superAdminSlice.ts` |
| Network | axios layer; feature override call | `src/networks/billing/superAdminNetwork.ts`, `src/serializers/superAdminSerializer.ts`, `src/models/superAdminModel.ts` |
| Companies | List and detail; detail has the feature override (kill switch, type, inventory) | `src/screens/SuperAdmin/CompanyManagement/CompanyDetailScreen.tsx` |
| Env | `EXPO_PUBLIC_API_URL` | `src/config/*` |

## E-invoicing additions

Same as Admin-Web, in the app's components:

- An "E-invoicing" switch on company detail.
- A health card: counts, certificate expiry, token status.
- A support retry with an `Idempotency-Key`.

No keys, tokens or secrets are shown.
