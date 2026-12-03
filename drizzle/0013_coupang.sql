CREATE TABLE "coupang_order_items" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"shipment_box_id" text NOT NULL,
	"vendor_item_id" text NOT NULL,
	"ordered_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"status" text,
	"seller_product_id" text,
	"product_name" text,
	"quantity" integer DEFAULT 0 NOT NULL,
	"sales_price" numeric(14, 2) DEFAULT '0' NOT NULL,
	"order_price" numeric(14, 2) DEFAULT '0' NOT NULL,
	"discount_price" numeric(14, 2) DEFAULT '0' NOT NULL,
	"revenue" numeric(14, 2) DEFAULT '0' NOT NULL,
	"shipping_price" numeric(14, 2) DEFAULT '0' NOT NULL,
	"canceled" boolean DEFAULT false NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "coupang_items_ordered_idx" ON "coupang_order_items" USING btree ("ordered_at");--> statement-breakpoint
CREATE INDEX "coupang_items_order_idx" ON "coupang_order_items" USING btree ("order_id");--> statement-breakpoint
ALTER TABLE "coupang_order_items" ENABLE ROW LEVEL SECURITY;