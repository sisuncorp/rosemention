CREATE TABLE "naver_ad_daily" (
	"date" date NOT NULL,
	"campaign_id" text NOT NULL,
	"campaign_name" text NOT NULL,
	"campaign_type" text,
	"store" text NOT NULL,
	"impressions" integer DEFAULT 0 NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"cost" numeric(14, 2) DEFAULT '0' NOT NULL,
	"conversions" numeric(12, 2) DEFAULT '0' NOT NULL,
	"conv_revenue" numeric(14, 2) DEFAULT '0' NOT NULL,
	"rank_weighted" numeric(16, 2) DEFAULT '0' NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "naver_ad_daily_date_campaign_id_pk" PRIMARY KEY("date","campaign_id")
);
--> statement-breakpoint
ALTER TABLE "naver_ad_daily" ENABLE ROW LEVEL SECURITY;