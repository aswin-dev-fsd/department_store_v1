CREATE INDEX "bill_lines_bill_id_idx" ON "bill_lines" USING btree ("bill_id");--> statement-breakpoint
CREATE INDEX "bill_payments_bill_id_idx" ON "bill_payments" USING btree ("bill_id");--> statement-breakpoint
CREATE INDEX "bills_branch_created_idx" ON "bills" USING btree ("branch_id","created_at","id");