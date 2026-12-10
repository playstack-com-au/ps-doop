CREATE TABLE "canvas_invites" (
	"id" text PRIMARY KEY NOT NULL,
	"canvas_id" text NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"name" text,
	"invited_by" text NOT NULL,
	"created_at" bigint NOT NULL,
	"expires_at" bigint NOT NULL,
	"accepted_at" bigint
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "client" boolean DEFAULT false;--> statement-breakpoint
CREATE UNIQUE INDEX "canvas_invites_canvas_email_idx" ON "canvas_invites" USING btree ("canvas_id","email");--> statement-breakpoint
CREATE INDEX "canvas_invites_email_idx" ON "canvas_invites" USING btree ("email");