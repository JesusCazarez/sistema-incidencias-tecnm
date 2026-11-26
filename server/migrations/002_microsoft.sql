-- Vinculación con cuentas Microsoft (Entra ID) del dominio institucional.
ALTER TABLE usuarios ADD COLUMN ms_oid TEXT;
ALTER TABLE usuarios ADD COLUMN proveedor TEXT NOT NULL DEFAULT 'local';
CREATE UNIQUE INDEX ux_usuarios_ms_oid ON usuarios (ms_oid) WHERE ms_oid IS NOT NULL;
