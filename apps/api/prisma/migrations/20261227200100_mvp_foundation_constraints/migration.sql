-- Una partida finalizada tiene resultado y fecha; una abierta, ninguno de los dos.
-- "Completada" y "Abandonada" anteriores al MVP siguen abiertas: solo cuenta finishedAt.
ALTER TABLE "Run"
ADD CONSTRAINT "Run_outcome_finishedAt_check"
CHECK (("outcome" IS NULL) = ("finishedAt" IS NULL));

ALTER TABLE "Run"
ADD CONSTRAINT "Run_outcome_value_check"
CHECK ("outcome" IN ('completed', 'lost', 'abandoned'));

-- La cantidad máxima de encuentros fallidos se define en B2 (T-3).
ALTER TABLE "Run"
ADD CONSTRAINT "Run_failedEncounters_array_check"
CHECK (jsonb_typeof("failedEncounters") = 'array');

-- CASE garantiza que la cantidad se mida solo sobre un array.
ALTER TABLE "Run"
ADD CONSTRAINT "Run_objectives_array_check"
CHECK (
    CASE
        WHEN jsonb_typeof("objectives") = 'array' THEN jsonb_array_length("objectives") <= 30
        ELSE false
    END
);

-- Sin reglas o sin elementos se guarda NULL. Un null de JSON sería un segundo "vacío".
ALTER TABLE "RunConfiguration"
ADD CONSTRAINT "RunConfiguration_rules_object_check"
CHECK (jsonb_typeof("rules") = 'object');

ALTER TABLE "RunOverlay"
ADD CONSTRAINT "RunOverlay_widgets_object_check"
CHECK (jsonb_typeof("widgets") = 'object');

ALTER TABLE "RunOverlay"
ADD CONSTRAINT "RunOverlay_designVersion_check"
CHECK ("designVersion" >= 0);

-- Una ubicación es una clave del catálogo o un texto libre, nunca las dos cosas.
ALTER TABLE "RunPokemon"
ADD CONSTRAINT "RunPokemon_location_check"
CHECK ("locationKey" IS NULL OR "locationName" IS NULL);

-- El mismo rango que "speciesId".
ALTER TABLE "RunPokemon"
ADD CONSTRAINT "RunPokemon_originSpeciesId_range_check"
CHECK ("originSpeciesId" BETWEEN 1 AND 9999);

ALTER TABLE "RunEvent"
ADD CONSTRAINT "RunEvent_data_object_check"
CHECK (jsonb_typeof("data") = 'object');

-- Puede faltar quién anuló (cuenta eliminada), pero no la fecha.
ALTER TABLE "RunEvent"
ADD CONSTRAINT "RunEvent_voided_check"
CHECK ("voidedById" IS NULL OR "voidedAt" IS NOT NULL);
