-- Verifica los permisos efectivos y espera a las transacciones anteriores. Requiere permissions.sql
-- y las mismas opciones que al pausar. Solo si responde PAUSE EFFECTIVE se puede volver atrás.
SELECT pg_temp.runvista_confirm_pause() AS result;
