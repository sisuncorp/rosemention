CREATE TABLE "product_links" (
	"store" text NOT NULL,
	"product_id" text NOT NULL,
	"group_id" text NOT NULL,
	"matched_name" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_links_store_product_id_pk" PRIMARY KEY("store","product_id")
);
--> statement-breakpoint
ALTER TABLE "smartstore_product_orders" ADD COLUMN "product_class" text;--> statement-breakpoint
ALTER TABLE "product_links" ENABLE ROW LEVEL SECURITY;