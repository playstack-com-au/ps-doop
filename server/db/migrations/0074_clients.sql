CREATE TABLE "client_canvases" (
	"client_id" text NOT NULL,
	"canvas_id" text NOT NULL,
	"added_at" bigint NOT NULL,
	CONSTRAINT "client_canvases_client_id_canvas_id_pk" PRIMARY KEY("client_id","canvas_id")
);
--> statement-breakpoint
CREATE TABLE "client_people" (
	"id" text PRIMARY KEY NOT NULL,
	"client_id" text NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"user_id" text,
	"invited_by" text NOT NULL,
	"invited_at" bigint NOT NULL,
	"joined_at" bigint
);
--> statement-breakpoint
CREATE TABLE "clients" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "client_canvases_canvas_idx" ON "client_canvases" USING btree ("canvas_id");--> statement-breakpoint
CREATE UNIQUE INDEX "client_people_client_email_idx" ON "client_people" USING btree ("client_id","email");--> statement-breakpoint
CREATE INDEX "client_people_email_idx" ON "client_people" USING btree ("email");--> statement-breakpoint
CREATE INDEX "client_people_user_idx" ON "client_people" USING btree ("user_id");