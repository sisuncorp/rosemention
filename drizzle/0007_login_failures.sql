CREATE TABLE "login_failures" (
	"username" text NOT NULL,
	"ip_hash" text NOT NULL,
	"failed_count" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"updated_at" timestamp with time zone,
	CONSTRAINT "login_failures_username_ip_hash_pk" PRIMARY KEY("username","ip_hash")
);--> statement-breakpoint
ALTER TABLE "login_failures" ENABLE ROW LEVEL SECURITY;
