CREATE TABLE "chart_views" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"metrics" text[] NOT NULL,
	"range" text NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chart_views" ADD CONSTRAINT "chart_views_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "chart_views" ENABLE ROW LEVEL SECURITY;
