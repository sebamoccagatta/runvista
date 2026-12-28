-- Activa la pausa en la base. Requiere permissions.sql en la misma sesión.
-- Todavía no alcanza: la pausa es efectiva recién cuando confirm-pause.sql lo dice.
SELECT pg_temp.runvista_apply(pg_temp.runvista_paused_mode()) AS result;
