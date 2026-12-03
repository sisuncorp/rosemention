ALTER TABLE "naver_ad_daily" ADD COLUMN "purchases" numeric(12, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "naver_ad_daily" ADD COLUMN "purchase_revenue" numeric(14, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "naver_ad_daily" ADD COLUMN "cart_adds" numeric(12, 2) DEFAULT '0' NOT NULL;