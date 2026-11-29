CREATE TABLE "inferops_session" ("sessionId" TEXT PRIMARY KEY REFERENCES "session"("id") ON DELETE CASCADE, "credentials" TEXT NOT NULL);
