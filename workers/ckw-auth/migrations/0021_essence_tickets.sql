-- Sage-signed Essence tickets (2026-12-13): each ticket id can be redeemed once, across all Members.
CREATE TABLE IF NOT EXISTS essence_tickets (id TEXT PRIMARY KEY, used_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS essence_tickets_used_at ON essence_tickets (used_at);
