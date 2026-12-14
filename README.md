# Meetta Talent OS

A localized Next.js App Router starter for talent operations, organized by feature ownership.

## Catalog hierarchy

The catalog is managed as one drill-down (planned in [docs/features/26-program-hierarchy.md](docs/features/26-program-hierarchy.md), not built yet):

```
Program (program type: caregiver, E-7-M, root, metro, GKS, general)
  └─ Routes (one program per route; connected from the program's detail modal)
       └─ Universities (offerings: one route + one university)
            └─ Departments (picked from one global list)
```

- Programs (`/programs`) and Routes (`/routes`) each have their own table, Add and save.
- "Offering" is the word for what older docs call a program (`university_programs`).

## Run locally

```bash
npm install
npm run dev
```