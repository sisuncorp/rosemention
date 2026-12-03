CREATE TABLE "cafe24_orders" (
	"order_id" text PRIMARY KEY NOT NULL,
	"order_date" timestamp with time zone,
	"payment_date" timestamp with time zone,
	"payment_amount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"paid" boolean DEFAULT false NOT NULL,
	"canceled" boolean DEFAULT false NOT NULL,
	"payment_methods" text,
	"payment_method_names" text,
	"easypay_name" text,
	"market_id" text,
	"easypay" text,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cafe24_tokens" (
	"mall_id" text PRIMARY KEY NOT NULL,
	"access_token" text,
	"access_expires_at" timestamp with time zone,
	"refresh_token" text NOT NULL,
	"refresh_expires_at" timestamp with time zone,
	"scopes" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "cafe24_orders_order_date_idx" ON "cafe24_orders" USING btree ("order_date");--> statement-breakpoint
ALTER TABLE "cafe24_orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cafe24_tokens" ENABLE ROW LEVEL SECURITY;