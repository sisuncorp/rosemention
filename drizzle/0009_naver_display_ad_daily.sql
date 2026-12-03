CREATE TABLE "naver_display_ad_daily" (
	"date" date NOT NULL,
	"campaign_id" text NOT NULL,
	"campaign_name" text NOT NULL,
	"objective" text,
	"store" text DEFAULT 'smartstore' NOT NULL,
	"impressions" integer DEFAULT 0 NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"cost" numeric(14, 2) DEFAULT '0' NOT NULL,
	"conversions" numeric(12, 2) DEFAULT '0' NOT NULL,
	"purchases" integer DEFAULT 0 NOT NULL,
	"cart_adds" integer DEFAULT 0 NOT NULL,
	"conv_revenue" numeric(14, 2) DEFAULT '0' NOT NULL,
	"purchase_revenue" numeric(14, 2) DEFAULT '0' NOT NULL,
	"source" text DEFAULT 'upload' NOT NULL,
	"updated_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "naver_display_ad_daily_date_campaign_id_pk" PRIMARY KEY("date","campaign_id")
);

--> statement-breakpoint
ALTER TABLE "naver_display_ad_daily" ENABLE ROW LEVEL SECURITY;