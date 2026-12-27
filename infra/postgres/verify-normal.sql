-- Comprueba los permisos normales sin cambiar nada. Requiere permissions.sql en la misma sesión.
SELECT pg_temp.runvista_verify('normal') AS result;
