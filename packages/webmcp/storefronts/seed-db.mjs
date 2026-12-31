/** web-phoenix reads SQLite, not the API: write it the same catalogue, in Prisma's table shape. */
import { mkdirSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { PRODUCTS } from './products.mjs'

const file = process.argv[2]
mkdirSync(dirname(file), { recursive: true })
rmSync(file, { force: true })
const db = new DatabaseSync(file)
db.exec('CREATE TABLE "Product" (id TEXT PRIMARY KEY, name TEXT, description TEXT, price REAL, image TEXT, stock INTEGER)')
const insert = db.prepare('INSERT INTO "Product" VALUES (?, ?, ?, ?, ?, ?)')
for (const { id, name, description, price, image, stock } of PRODUCTS) insert.run(id, name, description, price, image, stock)
db.close()
