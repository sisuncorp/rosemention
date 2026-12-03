CREATE TABLE "smartstore_product_orders" (
	"product_order_id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"payment_date" timestamp with time zone,
	"order_date" timestamp with time zone,
	"status" text,
	"claim_type" text,
	"claim_status" text,
	"product_id" text,
	"product_name" text,
	"quantity" integer DEFAULT 0 NOT NULL,
	"payment_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"delivery_fee" numeric(14, 2) DEFAULT '0' NOT NULL,
	"package_number" text,
	"remain_payment_amount" numeric(14, 2),
	"inflow_path" text,
	"last_changed_at" timestamp with time zone,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_state" (
	"key" text PRIMARY KEY NOT NULL,
	"cursor" timestamp with time zone,
	"last_run_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"last_error" text,
	"locked_until" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "smartstore_po_payment_idx" ON "smartstore_product_orders" USING btree ("payment_date");--> statement-breakpoint
CREATE INDEX "smartstore_po_order_idx" ON "smartstore_product_orders" USING btree ("order_id");--> statement-breakpoint
ALTER TABLE "smartstore_product_orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sync_state" ENABLE ROW LEVEL SECURITY;