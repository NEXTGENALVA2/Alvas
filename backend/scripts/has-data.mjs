// Prints "yes" when the database already has users, so setup doesn't seed over real data.
import "dotenv/config";
import pg from "pg";

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const { rows } = await db.query('select exists (select 1 from "User") as found');
await db.end();
console.log(rows[0].found ? "yes" : "no");
