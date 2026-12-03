ALTER TABLE "bills" ADD COLUMN "idempotency_key" uuid;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "request_hash" text;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_idempotency_key_key" UNIQUE("idempotency_key");