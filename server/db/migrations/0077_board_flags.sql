CREATE TABLE "board_flags" (
	"canvas_id" text PRIMARY KEY NOT NULL,
	"not_in_linear" boolean DEFAULT false NOT NULL,
	"set_by" text NOT NULL,
	"set_at" bigint NOT NULL
);
