CREATE TABLE "drafts" (
	"id" text PRIMARY KEY NOT NULL,
	"canvas_id" text NOT NULL,
	"frame_ids" jsonb NOT NULL,
	"comment_id" text,
	"reply" text NOT NULL,
	"status" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" bigint NOT NULL,
	"closed_at" bigint,
	"closed_by" text,
	"publish_id" text
);
--> statement-breakpoint
CREATE TABLE "published_frames" (
	"id" text PRIMARY KEY NOT NULL,
	"canvas_id" text NOT NULL,
	"frame_id" text NOT NULL,
	"page_id" text NOT NULL,
	"publish_id" text NOT NULL,
	"name" text NOT NULL,
	"x" double precision NOT NULL,
	"y" double precision NOT NULL,
	"width" double precision NOT NULL,
	"height" double precision NOT NULL,
	"z" double precision,
	"html" text NOT NULL,
	"removed" boolean DEFAULT false NOT NULL,
	"published_at" bigint NOT NULL,
	"published_by" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "client_thread" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "snapshot_id" text;--> statement-breakpoint
CREATE INDEX "drafts_canvas_idx" ON "drafts" USING btree ("canvas_id","status");--> statement-breakpoint
CREATE INDEX "published_frames_frame_idx" ON "published_frames" USING btree ("canvas_id","frame_id","published_at");