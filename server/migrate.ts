import { query } from './db.js'
import { alignSchedulesCsdFromExistingDemms } from './demm-csd-alignment.js'
import { ensureMeterRegistryFromSchedules } from './ensure-meter-registry.js'
import { ensureFillingDeviationsFromSchedules } from './filling-deviations.js'
import { seedAlinhamentoPadroes } from './alinhamento-padroes-seed.js'
import { cadastrarAnalisadoresFaltantes } from './analisador-cadastro-faltante.js'

const CRITICAL_COLUMNS = [
  `ALTER TABLE meter_schedules ADD COLUMN IF NOT EXISTS scheduling_notes TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE meter_schedules ADD COLUMN IF NOT EXISTS partner_user_id TEXT`,
  `ALTER TABLE meter_schedules ADD COLUMN IF NOT EXISTS partner_name TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE meter_schedules ADD COLUMN IF NOT EXISTS partner_registration TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE meter_schedules ADD COLUMN IF NOT EXISTS envelope_photo TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE meter_schedules ADD COLUMN IF NOT EXISTS envelope_seal TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE meter_schedules ADD COLUMN IF NOT EXISTS toi_collaborator1_name TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE meter_schedules ADD COLUMN IF NOT EXISTS toi_collaborator1_registration TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE meter_schedules ADD COLUMN IF NOT EXISTS toi_collaborator2_name TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE meter_schedules ADD COLUMN IF NOT EXISTS toi_collaborator2_registration TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE meter_schedules ADD COLUMN IF NOT EXISTS toi_team_reason TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE meter_schedules ADD COLUMN IF NOT EXISTS delay_dismissed_at TIMESTAMPTZ`,
  `ALTER TABLE meter_schedules ADD COLUMN IF NOT EXISTS trail_step TEXT NOT NULL DEFAULT 'Entrada de medidores'`,
  `ALTER TABLE ratm_laudos ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ`,
  `ALTER TABLE ratm_laudos ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ`,
  `ALTER TABLE ratm_laudos ADD COLUMN IF NOT EXISTS approved_by_user_id TEXT`,
  `ALTER TABLE meter_registry ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE meter_registry ADD COLUMN IF NOT EXISTS trail_step TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE meter_registry ADD COLUMN IF NOT EXISTS excluded_at TIMESTAMPTZ`,
  `ALTER TABLE meter_registry ADD COLUMN IF NOT EXISTS excluded_by TEXT`,
  `ALTER TABLE meter_registry ADD COLUMN IF NOT EXISTS exclusion_justification TEXT NOT NULL DEFAULT ''`,
]

/** Colunas usadas no agendamento e na aprovação, mesmo se o restante da migração falhar. */
export async function ensureCriticalColumns() {
  for (const sql of CRITICAL_COLUMNS) {
    try {
      await query(sql)
    } catch (error) {
      console.error('Coluna essencial não aplicada:', error)
    }
  }
}

export async function migrate() {
  await ensureCriticalColumns()
  await query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      registration TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK (role IN ('admin', 'compras', 'field')),
      approval_status TEXT NOT NULL CHECK (approval_status IN ('approved', 'pending', 'rejected')),
      requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      approved_at TIMESTAMPTZ,
      rejected_at TIMESTAMPTZ,
      rejection_reason TEXT NOT NULL DEFAULT '',
      birth_date TEXT NOT NULL DEFAULT '',
      job_title TEXT NOT NULL DEFAULT '',
      cpf TEXT NOT NULL DEFAULT '',
      personal_description TEXT NOT NULL DEFAULT '',
      hobby TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS homologation_requests (
      id TEXT PRIMARY KEY,
      requester_user_id TEXT NOT NULL REFERENCES users(id),
      requester_name TEXT NOT NULL,
      requester_registration TEXT NOT NULL,
      requester_email TEXT NOT NULL,
      requester_area TEXT NOT NULL DEFAULT 'Compras',
      order_number TEXT NOT NULL,
      manufacturer TEXT NOT NULL,
      justification TEXT NOT NULL DEFAULT '',
      requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      status TEXT NOT NULL DEFAULT 'Recebido'
    );

    CREATE TABLE IF NOT EXISTS homologation_request_items (
      id SERIAL PRIMARY KEY,
      request_id TEXT NOT NULL REFERENCES homologation_requests(id) ON DELETE CASCADE,
      equipment_type TEXT NOT NULL,
      material_code TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS manufacturers (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS password_records (
      id TEXT PRIMARY KEY,
      meter TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      manufacturer TEXT NOT NULL,
      material_type TEXT NOT NULL,
      order_number TEXT NOT NULL DEFAULT '',
      password_type TEXT NOT NULL,
      digits INTEGER NOT NULL,
      source TEXT NOT NULL DEFAULT 'generated',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS materials (
      id SERIAL PRIMARY KEY,
      material TEXT NOT NULL,
      old_code TEXT NOT NULL,
      new_code TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL,
      manufacturer TEXT NOT NULL DEFAULT '',
      prefix TEXT NOT NULL DEFAULT '',
      equipment_type TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ratm_laudos (
      id TEXT PRIMARY KEY,
      ratm_number INTEGER NOT NULL,
      meter TEXT NOT NULL,
      client TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      status TEXT NOT NULL DEFAULT 'Pendente'
        CHECK (status IN ('Pendente', 'Aprovado', 'Reprovado')),
      form_data JSONB NOT NULL,
      created_by_user_id TEXT REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS ensaios_manual_blocks (
      blocked_date DATE PRIMARY KEY,
      reason TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by_user_id TEXT REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS csds (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      address TEXT NOT NULL,
      cities JSONB NOT NULL DEFAULT '[]'::jsonb,
      responsible_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id BIGSERIAL PRIMARY KEY,
      occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      user_id TEXT REFERENCES users(id),
      user_registration TEXT,
      user_role TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      summary TEXT,
      ip_address TEXT,
      user_agent TEXT,
      old_data JSONB,
      new_data JSONB,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_occurred_at ON audit_logs (occurred_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id);

    CREATE TABLE IF NOT EXISTS meter_schedules (
      id TEXT PRIMARY KEY,
      meter TEXT NOT NULL,
      installation TEXT NOT NULL,
      toi TEXT NOT NULL,
      note TEXT NOT NULL,
      csd TEXT NOT NULL,
      client_present TEXT NOT NULL CHECK (client_present IN ('sim', 'nao')),
      scheduling_notes TEXT NOT NULL DEFAULT '',
      scheduled_at TIMESTAMPTZ NOT NULL,
      trail_step TEXT NOT NULL DEFAULT 'Entrada de medidores',
      source TEXT NOT NULL DEFAULT 'field_team',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by_user_id TEXT REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_meter_schedules_trail_step ON meter_schedules (trail_step);
    CREATE INDEX IF NOT EXISTS idx_meter_schedules_meter ON meter_schedules (meter);

    CREATE TABLE IF NOT EXISTS demm_documents (
      id TEXT PRIMARY KEY,
      meter_schedule_id TEXT REFERENCES meter_schedules(id) ON DELETE SET NULL,
      meter TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_data BYTEA NOT NULL,
      extracted_meters JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by_user_id TEXT REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_demm_documents_meter ON demm_documents (meter);
    CREATE INDEX IF NOT EXISTS idx_demm_documents_schedule ON demm_documents (meter_schedule_id);

    CREATE TABLE IF NOT EXISTS meter_inspection_documents (
      id TEXT PRIMARY KEY,
      meter_schedule_id TEXT NOT NULL UNIQUE REFERENCES meter_schedules(id) ON DELETE CASCADE,
      file_name TEXT NOT NULL,
      file_data BYTEA NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by_user_id TEXT REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_meter_inspection_documents_schedule
      ON meter_inspection_documents (meter_schedule_id);

    ALTER TABLE meter_inspection_documents ADD COLUMN IF NOT EXISTS extracted_meter TEXT;
    ALTER TABLE meter_inspection_documents ADD COLUMN IF NOT EXISTS extracted_lacre TEXT;
    ALTER TABLE meter_inspection_documents ADD COLUMN IF NOT EXISTS extracted_installation TEXT;
    ALTER TABLE meter_inspection_documents ADD COLUMN IF NOT EXISTS extracted_toi TEXT;
    ALTER TABLE meter_inspection_documents ADD COLUMN IF NOT EXISTS extracted_note TEXT;
    ALTER TABLE meter_inspection_documents ADD COLUMN IF NOT EXISTS blocked BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE meter_inspection_documents ADD COLUMN IF NOT EXISTS block_reason TEXT;

    -- O documento de inspeção passou a exigir dois modelos (TOI + Comunicado de Substituição),
    -- que podem ser anexados juntos ou separados: um registro por tipo em vez de um único
    -- documento por agendamento.
    ALTER TABLE meter_inspection_documents ADD COLUMN IF NOT EXISTS doc_type TEXT NOT NULL DEFAULT 'ambos';
    ALTER TABLE meter_inspection_documents
      DROP CONSTRAINT IF EXISTS meter_inspection_documents_meter_schedule_id_key;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_meter_inspection_documents_schedule_doctype
      ON meter_inspection_documents (meter_schedule_id, doc_type);

    CREATE TABLE IF NOT EXISTS meter_registry (
      id TEXT PRIMARY KEY,
      legacy_id INTEGER NOT NULL,
      meter TEXT NOT NULL UNIQUE,
      installation TEXT NOT NULL DEFAULT '',
      toi TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      csd TEXT NOT NULL DEFAULT '',
      client TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT '',
      trail_step TEXT NOT NULL DEFAULT 'Entrada de medidores',
      manufacturer TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      ratm_number TEXT,
      delivered_by TEXT,
      scheduling_notes TEXT NOT NULL DEFAULT '',
      available_at TIMESTAMPTZ,
      scheduled_at TIMESTAMPTZ,
      received_at TIMESTAMPTZ,
      imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_meter_registry_meter ON meter_registry (meter);
    CREATE INDEX IF NOT EXISTS idx_meter_registry_status ON meter_registry (status);
    CREATE INDEX IF NOT EXISTS idx_meter_registry_trail_step ON meter_registry (trail_step);

    CREATE TABLE IF NOT EXISTS catalog_options (
      id SERIAL PRIMARY KEY,
      catalog_key TEXT NOT NULL,
      value TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      UNIQUE (catalog_key, value)
    );

    CREATE INDEX IF NOT EXISTS idx_catalog_options_key ON catalog_options (catalog_key);

    CREATE TABLE IF NOT EXISTS process_assignments (
      process_key TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('executor1', 'executor2', 'executor3')),
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (process_key, role)
    );

    CREATE INDEX IF NOT EXISTS idx_process_assignments_user
      ON process_assignments (user_id);

    CREATE TABLE IF NOT EXISTS org_cells (
      id TEXT PRIMARY KEY,
      area_id TEXT NOT NULL DEFAULT 'Gestão Operacional',
      label TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      responsible_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_org_cells_area
      ON org_cells (area_id, sort_order, label);

    CREATE TABLE IF NOT EXISTS org_areas (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      responsible_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      substitute_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `)

  await query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS work_area TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS work_subtype TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS whatsapp TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS rejection_reason TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS employment_type TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS third_party_company TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS locality TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS edp_unit TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_photo TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS access_areas JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS access_processes JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE password_records ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'generated';
    ALTER TABLE password_records ADD COLUMN IF NOT EXISTS master_password TEXT NOT NULL DEFAULT '';
    ALTER TABLE password_records ADD COLUMN IF NOT EXISTS password_ak TEXT NOT NULL DEFAULT '';
    ALTER TABLE password_records ADD COLUMN IF NOT EXISTS password_ek TEXT NOT NULL DEFAULT '';
    ALTER TABLE password_records ADD COLUMN IF NOT EXISTS password_lls TEXT NOT NULL DEFAULT '';
    ALTER TABLE password_records ADD COLUMN IF NOT EXISTS password_complement TEXT NOT NULL DEFAULT '';
    ALTER TABLE password_records ADD COLUMN IF NOT EXISTS password_hex TEXT NOT NULL DEFAULT '';
    ALTER TABLE password_records ADD COLUMN IF NOT EXISTS password_extra TEXT NOT NULL DEFAULT '';
    ALTER TABLE ensaios_manual_blocks ADD COLUMN IF NOT EXISTS reason TEXT NOT NULL DEFAULT '';
    ALTER TABLE csds ADD COLUMN IF NOT EXISTS cities JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE csds ALTER COLUMN responsible_user_id DROP NOT NULL;
    ALTER TABLE demm_documents ADD COLUMN IF NOT EXISTS extracted_meters JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE demm_documents ADD COLUMN IF NOT EXISTS document_number TEXT;
    ALTER TABLE demm_documents ADD COLUMN IF NOT EXISTS emission_date TEXT;
    ALTER TABLE demm_documents ADD COLUMN IF NOT EXISTS csd_id TEXT REFERENCES csds(id) ON DELETE SET NULL;
    ALTER TABLE demm_documents ADD COLUMN IF NOT EXISTS target_week_start DATE;
    ALTER TABLE demm_documents ADD COLUMN IF NOT EXISTS imported_by_lab BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE demm_documents ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
    ALTER TABLE demm_documents ADD COLUMN IF NOT EXISTS rejected_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
    ALTER TABLE demm_documents ADD COLUMN IF NOT EXISTS rejected_by_name TEXT NOT NULL DEFAULT '';
    CREATE INDEX IF NOT EXISTS idx_demm_documents_csd_id ON demm_documents (csd_id);
    ALTER TABLE org_cells ADD COLUMN IF NOT EXISTS substitute_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS vacation_required_since TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS approved_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;

    CREATE TABLE IF NOT EXISTS user_vacation_periods (
      id SERIAL PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      absence_type TEXT NOT NULL DEFAULT 'ferias',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (end_date >= start_date)
    );

    CREATE INDEX IF NOT EXISTS idx_user_vacation_periods_user
      ON user_vacation_periods (user_id, start_date);
  `)

  await query(`
    ALTER TABLE password_records
      ADD COLUMN IF NOT EXISTS master_password TEXT NOT NULL DEFAULT '';
  `)
  await query(`
    ALTER TABLE password_records
      ADD COLUMN IF NOT EXISTS password_ak TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS password_ek TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS password_lls TEXT NOT NULL DEFAULT '';
  `)
  await query(`
    ALTER TABLE password_records
      ADD COLUMN IF NOT EXISTS password_complement TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS password_hex TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS password_extra TEXT NOT NULL DEFAULT '';
  `)

  await query(`
    ALTER TABLE user_vacation_periods
      ADD COLUMN IF NOT EXISTS absence_type TEXT NOT NULL DEFAULT 'ferias';
  `)
  await query(`
    ALTER TABLE user_vacation_periods
      ADD COLUMN IF NOT EXISTS absence_label TEXT NOT NULL DEFAULT '';
  `)
  await query(`
    ALTER TABLE user_vacation_periods
      ADD COLUMN IF NOT EXISTS absence_attachment TEXT NOT NULL DEFAULT '';
  `)
  await query(`
    ALTER TABLE user_vacation_periods
      ADD COLUMN IF NOT EXISTS absence_attachment_name TEXT NOT NULL DEFAULT '';
  `)
  await query(`
    ALTER TABLE user_vacation_periods
      ADD COLUMN IF NOT EXISTS substitute_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
  `)

  // Renomeia área Gestão → Gestão Operacional (dados já existentes).
  await query(`
    UPDATE org_cells
    SET area_id = 'Gestão Operacional'
    WHERE area_id = 'Gestão';

    INSERT INTO org_areas (id, label, description, responsible_user_id, substitute_user_id, created_at, updated_at)
    SELECT
      'Gestão Operacional',
      'Gestão Operacional',
      description,
      responsible_user_id,
      substitute_user_id,
      created_at,
      updated_at
    FROM org_areas
    WHERE id = 'Gestão'
    ON CONFLICT (id) DO UPDATE SET
      label = EXCLUDED.label,
      responsible_user_id = COALESCE(org_areas.responsible_user_id, EXCLUDED.responsible_user_id),
      substitute_user_id = COALESCE(org_areas.substitute_user_id, EXCLUDED.substitute_user_id);

    DELETE FROM org_areas WHERE id = 'Gestão';

    UPDATE users
    SET access_areas = (
      SELECT COALESCE(
        jsonb_agg(
          CASE
            WHEN value = 'Gestão' THEN to_jsonb('Gestão Operacional'::text)
            ELSE to_jsonb(value)
          END
        ),
        '[]'::jsonb
      )
      FROM jsonb_array_elements_text(access_areas) AS value
    )
    WHERE access_areas @> '["Gestão"]'::jsonb;
  `)

  // Integração com Agendamento Lab Med: perfil field + compartilhamento do mesmo Postgres
  await query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'users_role_check' AND conrelid = 'users'::regclass
      ) THEN
        ALTER TABLE users DROP CONSTRAINT users_role_check;
      END IF;
      ALTER TABLE users
        ADD CONSTRAINT users_role_check
        CHECK (role IN ('admin', 'compras', 'field'));
    END $$;
  `)

  // Permite status rejected na reprovação de cadastros pendentes.
  await query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'users_approval_status_check' AND conrelid = 'users'::regclass
      ) THEN
        ALTER TABLE users DROP CONSTRAINT users_approval_status_check;
      END IF;
      ALTER TABLE users
        ADD CONSTRAINT users_approval_status_check
        CHECK (approval_status IN ('approved', 'pending', 'rejected'));
    END $$;
  `)

  // Abrangência do engenheiro: novos rótulos no cadastro.
  await query(`
    UPDATE users SET work_subtype = 'Responsável por célula'
    WHERE work_subtype IN ('Área', 'Responsável de área', 'Responsável de célula');
    UPDATE users SET work_subtype = 'Responsável por sub-célula'
    WHERE work_subtype = 'Sub-área';
  `)

  // Senha em texto somente para visualização do administrador.
  await query(`
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS password_plain TEXT NOT NULL DEFAULT '';
  `)

  // Após reset pela equipe de suporte, o próximo login pede uma nova senha.
  await query(`
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
  `)

  // Equipe que lavrou o TOI (agendamento Backoffice).
  await query(`
    ALTER TABLE meter_schedules
      ADD COLUMN IF NOT EXISTS toi_collaborator1_name TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS toi_collaborator1_registration TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS toi_collaborator2_name TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS toi_collaborator2_registration TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS toi_team_reason TEXT NOT NULL DEFAULT '';
  `)

  // Renomeia escopo CSD: Lavratura de TOI → Lavratura de TOI - Equipe de Campo.
  await query(`
    UPDATE users
    SET work_subtype = 'Lavratura de TOI - Equipe de Campo'
    WHERE work_subtype = 'Lavratura de TOI';

    UPDATE catalog_options
    SET value = 'Lavratura de TOI - Equipe de Campo'
    WHERE catalog_key = 'escopo_csd'
      AND value = 'Lavratura de TOI';
  `)

  // Equipe de Campo, Ponto Focal e Backoffice não usam Agenda de férias.
  await query(`
    UPDATE users
    SET vacation_required_since = NULL
    WHERE work_subtype IN (
      'Lavratura de TOI - Equipe de Campo',
      'Lavratura de TOI - Ponto Focal',
      'Lavratura de TOI - Backoffice',
      'Lavratura de TOI'
    );
  `)

  // Parceiro do agendamento da equipe de campo.
  await query(`
    ALTER TABLE meter_schedules
      ADD COLUMN IF NOT EXISTS partner_user_id TEXT,
      ADD COLUMN IF NOT EXISTS partner_name TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS partner_registration TEXT NOT NULL DEFAULT '';
  `)

  // Foto do número do invólucro no agendamento de campo.
  await query(`
    ALTER TABLE meter_schedules
      ADD COLUMN IF NOT EXISTS envelope_photo TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS envelope_seal TEXT NOT NULL DEFAULT '';
  `)

  // Agendamento passivo (laboratório): quem agendou e a data do agendamento.
  await query(`
    ALTER TABLE meter_schedules
      ADD COLUMN IF NOT EXISTS scheduled_by_name TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS scheduling_date DATE;
  `)

  // Rafael Nunes: Engenheiro Responsável por célula Medição.
  await query(`
    UPDATE users
    SET access_areas = COALESCE((
      SELECT jsonb_agg(to_jsonb(value))
      FROM jsonb_array_elements_text(access_areas) AS value
      WHERE value <> 'Medição'
    ), '[]'::jsonb)
    WHERE role <> 'admin'
      AND job_title = 'Engenheiro'
      AND work_subtype IN ('Responsável por sub-célula', 'Sub-área')
      AND access_areas @> '["Medição"]'::jsonb
      AND name NOT ILIKE '%Rafael%'
      AND registration <> '11111'
  `)

  // CSD Ponto Focal: remove Laboratório de Medição da home (fica só Equipe de campo).
  await query(`
    UPDATE users
    SET access_areas = COALESCE((
      SELECT jsonb_agg(to_jsonb(value))
      FROM jsonb_array_elements_text(access_areas) AS value
      WHERE value <> 'Laboratório de Medição'
    ), '[]'::jsonb)
    WHERE work_area = 'CSD'
      AND work_subtype = 'Lavratura de TOI - Ponto Focal'
      AND access_areas @> '["Laboratório de Medição"]'::jsonb
  `)

  await query(`
    UPDATE users
    SET approval_status = 'approved',
        approved_at = COALESCE(approved_at, NOW()),
        role = CASE WHEN role = 'admin' THEN role ELSE 'compras' END,
        job_title = 'Engenheiro',
        work_area = 'Medição',
        work_subtype = 'Responsável por célula',
        access_areas = '[]'::jsonb,
        access_processes = '[]'::jsonb
    WHERE role <> 'admin'
      AND (name ILIKE '%Rafael Nunes%' OR registration = '11111')
  `)

  await query(`
    UPDATE org_cells
    SET responsible_user_id = u.id,
        updated_at = NOW()
    FROM users u
    WHERE org_cells.id = 'Medição'
      AND u.role <> 'admin'
      AND (u.name ILIKE '%Rafael Nunes%' OR u.registration = '11111')
  `)

  // Analista Medição: escopo padrão Atividades administrativas da Medição.
  await query(`
    UPDATE users
    SET work_subtype = 'Atividades administrativas da Medição',
        access_areas = '["Medição"]'::jsonb
    WHERE role <> 'admin'
      AND work_area = 'Medição'
      AND job_title = 'Analista'
      AND (work_subtype IS NULL OR TRIM(work_subtype) = '')
  `)

  // Estagiário Medição: só Agenda + Suporte (sem card Medição); processos ficam em access_processes.
  await query(`
    UPDATE users
    SET access_areas = '[]'::jsonb,
        work_subtype = ''
    WHERE role <> 'admin'
      AND work_area = 'Medição'
      AND job_title = 'Estagiário'
  `)

  // Processos: só Executor 1/2/3 (migra legado responsável/executor).
  await query(`
    ALTER TABLE process_assignments
      DROP CONSTRAINT IF EXISTS process_assignments_role_check
  `)
  await query(`
    UPDATE process_assignments
    SET role = 'executor1'
    WHERE role = 'executor'
  `)
  await query(`
    DELETE FROM process_assignments
    WHERE role NOT IN ('executor1', 'executor2', 'executor3')
  `)
  await query(`
    DO $$
    BEGIN
      ALTER TABLE process_assignments
        ADD CONSTRAINT process_assignments_role_check
        CHECK (role IN ('executor1', 'executor2', 'executor3'));
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `)

  // Chamados de suporte do portal.
  await query(`CREATE SEQUENCE IF NOT EXISTS support_ticket_seq START 1`)
  await query(`
    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      ticket_number TEXT NOT NULL UNIQUE,
      requester_user_id TEXT NOT NULL REFERENCES users(id),
      requester_name TEXT NOT NULL,
      requester_registration TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'aberto'
        CHECK (status IN ('aberto', 'respondido', 'fechado')),
      response TEXT NOT NULL DEFAULT '',
      responded_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      responded_by_name TEXT NOT NULL DEFAULT '',
      responded_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_support_tickets_created_at
      ON support_tickets (created_at DESC)
  `)
  await query(`
    ALTER TABLE support_tickets ALTER COLUMN requester_user_id DROP NOT NULL
  `)
  await query(`
    ALTER TABLE support_tickets
      ADD COLUMN IF NOT EXISTS requester_whatsapp TEXT NOT NULL DEFAULT ''
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS meter_models (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      manufacturer TEXT NOT NULL DEFAULT '',
      meter_type TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_meter_models_created_at
      ON meter_models (created_at DESC)
  `)
  await query(`
    ALTER TABLE meter_models
      ADD COLUMN IF NOT EXISTS voltage TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS current_rating TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS wires_elements TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS accuracy_class TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS meter_constant TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'cadastrado',
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS updated_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL
  `)
  await query(`CREATE SEQUENCE IF NOT EXISTS analisador_tensao_seq START 1`)
  await query(`
    CREATE TABLE IF NOT EXISTS analisadores_tensao (
      id TEXT PRIMARY KEY,
      equipment_number TEXT NOT NULL UNIQUE,
      numero_serie TEXT NOT NULL,
      modelo TEXT NOT NULL,
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_analisadores_tensao_created_at
      ON analisadores_tensao (created_at DESC)
  `)
  await query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_analisadores_tensao_numero_serie_unique
      ON analisadores_tensao (numero_serie)
  `)
  await query(`
    ALTER TABLE analisadores_tensao
      ADD COLUMN IF NOT EXISTS fabricante TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS classe TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS vn TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS vmax TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS instrumento TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS primeira_calibracao BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS data_ultima_calibracao DATE,
      ADD COLUMN IF NOT EXISTS identificacao_laudo TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS identificacao_laudo_base TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS resultado_ultima_calibracao TEXT
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS analisador_tensao_ensaio_medicoes (
      id SERIAL PRIMARY KEY,
      ensaio_id TEXT NOT NULL,
      analisador_id TEXT NOT NULL REFERENCES analisadores_tensao(id) ON DELETE CASCADE,
      voltage TEXT NOT NULL CHECK (voltage IN ('127V', '220V')),
      teste_numero INTEGER NOT NULL CHECK (teste_numero BETWEEN 1 AND 5),
      padrao_fase_a NUMERIC NOT NULL,
      padrao_fase_b NUMERIC NOT NULL,
      padrao_fase_c NUMERIC NOT NULL,
      equipamento_fase_a NUMERIC NOT NULL,
      equipamento_fase_b NUMERIC NOT NULL,
      equipamento_fase_c NUMERIC NOT NULL,
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    ALTER TABLE analisador_tensao_ensaio_medicoes
      ADD COLUMN IF NOT EXISTS identificacao_laudo TEXT NOT NULL DEFAULT ''
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_analisador_ensaio_medicoes_analisador
      ON analisador_tensao_ensaio_medicoes (analisador_id)
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_analisador_ensaio_medicoes_ensaio
      ON analisador_tensao_ensaio_medicoes (ensaio_id)
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS meter_model_unregistered (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      manufacturer TEXT NOT NULL DEFAULT '',
      meter_type TEXT NOT NULL DEFAULT '',
      voltage TEXT NOT NULL DEFAULT '',
      current_rating TEXT NOT NULL DEFAULT '',
      wires_elements TEXT NOT NULL DEFAULT '',
      accuracy_class TEXT NOT NULL DEFAULT '',
      meter_constant TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_meter_model_unregistered_created_at
      ON meter_model_unregistered (created_at DESC)
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS app_data_cleanups (
      key TEXT PRIMARY KEY,
      executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  {
    const cleanupKey = 'clear_meter_models_2026_08_05_b'
    const claimed = await query<{ key: string }>(
      `INSERT INTO app_data_cleanups (key)
       VALUES ($1)
       ON CONFLICT (key) DO NOTHING
       RETURNING key`,
      [cleanupKey],
    )
    if (claimed.rows.length) {
      await query(`DELETE FROM meter_models`)
    }
  }
  {
    const cleanupKey = 'manufacturers_eletra_energy_2026_08_05'
    const claimed = await query<{ key: string }>(
      `INSERT INTO app_data_cleanups (key)
       VALUES ($1)
       ON CONFLICT (key) DO NOTHING
       RETURNING key`,
      [cleanupKey],
    )
    if (claimed.rows.length) {
      await query(
        `DELETE FROM manufacturers
         WHERE LOWER(TRIM(name)) = 'eletra'
            OR LOWER(TRIM(name)) = 'nansen'`,
      )
      await query(
        `INSERT INTO manufacturers (name)
         VALUES ('Eletra Energy Solutions')
         ON CONFLICT (name) DO NOTHING`,
      )
      await query(
        `UPDATE password_records
         SET manufacturer = 'Eletra Energy Solutions'
         WHERE LOWER(TRIM(manufacturer)) = 'eletra'`,
      )
    }
  }
  await query(`
    CREATE TABLE IF NOT EXISTS presentations (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      link TEXT NOT NULL DEFAULT '',
      attachment TEXT NOT NULL DEFAULT '',
      attachment_name TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_presentations_created_at
      ON presentations (created_at DESC)
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS softwares (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      version_label TEXT NOT NULL DEFAULT '',
      attachment TEXT NOT NULL DEFAULT '',
      attachment_name TEXT NOT NULL DEFAULT '',
      link_url TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    ALTER TABLE softwares
      ADD COLUMN IF NOT EXISTS version_label TEXT NOT NULL DEFAULT ''
  `)
  await query(`
    ALTER TABLE softwares
      ADD COLUMN IF NOT EXISTS link_url TEXT NOT NULL DEFAULT ''
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_softwares_created_at
      ON softwares (created_at DESC)
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS software_downloads (
      id SERIAL PRIMARY KEY,
      software_id INTEGER NOT NULL REFERENCES softwares(id) ON DELETE CASCADE,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      kind TEXT NOT NULL DEFAULT 'arquivo',
      downloaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_software_downloads_software
      ON software_downloads (software_id, downloaded_at DESC)
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS treinamentos (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      audience TEXT NOT NULL DEFAULT '',
      cover_photo TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    ALTER TABLE treinamentos
      ADD COLUMN IF NOT EXISTS cover_photo TEXT NOT NULL DEFAULT ''
  `)
  await query(`
    ALTER TABLE treinamentos
      ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT ''
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS treinamento_publicos (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_treinamento_publicos_nome
      ON treinamento_publicos (lower(name))
  `)
  await query(`
    INSERT INTO treinamento_publicos (name, sort_order)
    SELECT sugerido.nome, sugerido.ordem
    FROM (VALUES
      ('Técnicos de campo', 0),
      ('Backoffice', 1),
      ('Telemedição', 2),
      ('Laboratório de medição', 3),
      ('Equipe de medição', 4),
      ('Gestores', 5),
      ('Terceiros', 6)
    ) AS sugerido(nome, ordem)
    WHERE NOT EXISTS (
      SELECT 1 FROM treinamento_publicos atual
      WHERE lower(atual.name) = lower(sugerido.nome)
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_treinamentos_created_at
      ON treinamentos (created_at DESC)
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS treinamento_arquivos (
      id SERIAL PRIMARY KEY,
      treinamento_id INTEGER NOT NULL REFERENCES treinamentos(id) ON DELETE CASCADE,
      attachment TEXT NOT NULL,
      attachment_name TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_treinamento_arquivos_treinamento
      ON treinamento_arquivos (treinamento_id, id)
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS treinamento_eventos (
      id SERIAL PRIMARY KEY,
      treinamento_id INTEGER NOT NULL REFERENCES treinamentos(id) ON DELETE CASCADE,
      realizado_em DATE NOT NULL,
      horario TEXT NOT NULL,
      modalidade TEXT NOT NULL,
      aplicador_nome TEXT NOT NULL,
      aplicador_matricula TEXT NOT NULL,
      share_token TEXT NOT NULL UNIQUE,
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT treinamento_eventos_modalidade_check
        CHECK (modalidade IN ('presencial', 'online', 'hibrido'))
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_treinamento_eventos_treinamento
      ON treinamento_eventos (treinamento_id, realizado_em DESC, id DESC)
  `)
  await query(`
    ALTER TABLE treinamento_eventos
      DROP CONSTRAINT IF EXISTS treinamento_eventos_modalidade_check
  `)
  await query(`
    ALTER TABLE treinamento_eventos
      ADD CONSTRAINT treinamento_eventos_modalidade_check
      CHECK (modalidade IN ('presencial', 'online', 'hibrido'))
  `)
  await query(`
    ALTER TABLE treinamento_eventos
      ADD COLUMN IF NOT EXISTS horario_fim TEXT NOT NULL DEFAULT ''
  `)
  await query(`
    UPDATE treinamento_eventos
    SET horario_fim = horario
    WHERE horario_fim = ''
  `)
  await query(`
    ALTER TABLE treinamento_eventos
      ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS cancelled_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS cancel_justification TEXT NOT NULL DEFAULT ''
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS treinamento_evento_evidencias (
      id SERIAL PRIMARY KEY,
      evento_id INTEGER NOT NULL REFERENCES treinamento_eventos(id) ON DELETE CASCADE,
      attachment TEXT NOT NULL,
      attachment_name TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_treinamento_evento_evidencias
      ON treinamento_evento_evidencias (evento_id, id)
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS treinamento_evento_presencas (
      id SERIAL PRIMARY KEY,
      evento_id INTEGER NOT NULL REFERENCES treinamento_eventos(id) ON DELETE CASCADE,
      attachment TEXT NOT NULL,
      attachment_name TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_treinamento_evento_presencas
      ON treinamento_evento_presencas (evento_id, id)
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS treinamento_evento_checkins (
      id SERIAL PRIMARY KEY,
      evento_id INTEGER NOT NULL REFERENCES treinamento_eventos(id) ON DELETE CASCADE,
      nome TEXT NOT NULL,
      matricula TEXT NOT NULL,
      whatsapp TEXT NOT NULL,
      termo_aceito BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_treinamento_checkin_matricula
      ON treinamento_evento_checkins (evento_id, lower(matricula))
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS treinamento_revisoes (
      id SERIAL PRIMARY KEY,
      treinamento_id INTEGER NOT NULL REFERENCES treinamentos(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      audience TEXT NOT NULL DEFAULT '',
      cover_photo TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_treinamento_revisoes_treinamento
      ON treinamento_revisoes (treinamento_id, created_at DESC, id DESC)
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS treinamento_revisao_arquivos (
      revisao_id INTEGER NOT NULL REFERENCES treinamento_revisoes(id) ON DELETE CASCADE,
      arquivo_id INTEGER NOT NULL REFERENCES treinamento_arquivos(id) ON DELETE CASCADE,
      PRIMARY KEY (revisao_id, arquivo_id)
    )
  `)
  await query(`
    ALTER TABLE treinamento_eventos
      ADD COLUMN IF NOT EXISTS revisao_id INTEGER REFERENCES treinamento_revisoes(id) ON DELETE SET NULL
  `)
  await query(`
    INSERT INTO treinamento_revisoes (
      treinamento_id, name, description, audience, cover_photo, created_by_user_id, created_at
    )
    SELECT t.id, t.name, t.description, t.audience, t.cover_photo, t.created_by_user_id, t.created_at
    FROM treinamentos t
    WHERE NOT EXISTS (
      SELECT 1 FROM treinamento_revisoes r WHERE r.treinamento_id = t.id
    )
  `)
  await query(`
    INSERT INTO treinamento_revisao_arquivos (revisao_id, arquivo_id)
    SELECT r.id, a.id
    FROM treinamento_arquivos a
    JOIN treinamento_revisoes r ON r.treinamento_id = a.treinamento_id
    WHERE (
      SELECT count(*) FROM treinamento_revisoes r2 WHERE r2.treinamento_id = a.treinamento_id
    ) = 1
      AND NOT EXISTS (
        SELECT 1 FROM treinamento_revisao_arquivos ra WHERE ra.arquivo_id = a.id
      )
  `)
  await query(`
    UPDATE treinamento_eventos e
    SET revisao_id = (
      SELECT r.id
      FROM treinamento_revisoes r
      WHERE r.treinamento_id = e.treinamento_id
      ORDER BY r.created_at ASC, r.id ASC
      LIMIT 1
    )
    WHERE e.revisao_id IS NULL
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS document_templates (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      config JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS consolidacao_carga_clientes (
      id SERIAL PRIMARY KEY,
      nome_cliente TEXT NOT NULL,
      instalacao TEXT NOT NULL,
      data_denuncia DATE NOT NULL,
      data_prevista_migracao DATE NOT NULL,
      nota TEXT NOT NULL,
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_consolidacao_carga_clientes_created_at
      ON consolidacao_carga_clientes (created_at DESC)
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS iq09_exports (
      month_key TEXT PRIMARY KEY,
      columns_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      rows_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      source_file TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await query(`
    CREATE TABLE IF NOT EXISTS memoria_massa_notas (
      id SERIAL PRIMARY KEY,
      nota TEXT NOT NULL,
      instalacao TEXT NOT NULL DEFAULT '',
      cliente TEXT NOT NULL DEFAULT '',
      observacao TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pendente'
        CHECK (status IN ('pendente', 'executada', 'conferida', 'baixada')),
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_memoria_massa_notas_status
      ON memoria_massa_notas (status)
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_memoria_massa_notas_nota
      ON memoria_massa_notas (nota)
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_memoria_massa_notas_created_at
      ON memoria_massa_notas (created_at DESC)
  `)
  await query(`
    ALTER TABLE memoria_massa_notas
      ADD COLUMN IF NOT EXISTS detalhes JSONB NOT NULL DEFAULT '{}'::jsonb
  `)

  // Consumo Irregular: Relatórios Aprovados, Consultar Medidor e Reagendar.
  await query(`
    UPDATE users
    SET access_areas = '["Laboratório de Medição"]'::jsonb,
        access_processes = '["Laboratório de Medição::Relatórios Aprovados","Laboratório de Medição::Consultar Medidor","Laboratório de Medição::Reagendar"]'::jsonb
    WHERE role <> 'admin'
      AND work_area = 'Consumo Irregular'
      AND approval_status = 'approved'
  `)

  // Senhas cadastradas via Adicionar passivo (id legado ou source).
  await query(`
    UPDATE password_records
    SET source = 'passivo'
    WHERE source <> 'passivo'
      AND id LIKE 'passivo-%'
  `)

  // CSD Leituras de faturamento: Medição (consulta de senha), sem Equipe de campo.
  await query(`
    UPDATE users
    SET access_areas = '["Medição"]'::jsonb
    WHERE role <> 'admin'
      AND work_area = 'CSD'
      AND REPLACE(TRIM(COALESCE(work_subtype, '')), '–', '-') = 'Leituras de faturamento'
  `)

  // Remove a base de medidores importada do Excel (contadores da trilha do lab).
  await query(`
    CREATE TABLE IF NOT EXISTS app_runtime_flags (
      key TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  const clearRegistryFlag = await query<{ key: string }>(
    `SELECT key FROM app_runtime_flags WHERE key = 'clear_meter_registry_import_v1'`,
  )
  if (!clearRegistryFlag.rows.length) {
    await query(`DELETE FROM meter_registry`)
    await query(
      `INSERT INTO app_runtime_flags (key) VALUES ('clear_meter_registry_import_v1')`,
    )
  }

  // Substituída pela tela "Medidores da semana" (calculada em tempo real a partir das DEMMs).
  await query(`DROP TABLE IF EXISTS meter_phase_history`)

  await query(`
    UPDATE demm_documents d
    SET imported_by_lab = true
    FROM users u
    WHERE d.created_by_user_id = u.id
      AND (
        u.role = 'admin'
        OR (u.work_area = 'Medição' AND u.work_subtype = 'Laboratório de Medição')
      )
  `)

  await query(`
    UPDATE demm_documents
    SET imported_by_lab = true
    WHERE target_week_start IS NOT NULL
  `)

  await query(`
    ALTER TABLE meter_schedules
      ADD COLUMN IF NOT EXISTS received_at TIMESTAMPTZ;
  `)

  await query(`
    ALTER TABLE meter_schedules
      ADD COLUMN IF NOT EXISTS cover_seal TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS meter_reading TEXT NOT NULL DEFAULT '';
  `)

  await query(`
    ALTER TABLE meter_inspection_documents
      ADD COLUMN IF NOT EXISTS extracted_cover_seal TEXT,
      ADD COLUMN IF NOT EXISTS extracted_reading TEXT,
      ADD COLUMN IF NOT EXISTS extracted_scheduled_at TEXT,
      ADD COLUMN IF NOT EXISTS extracted_meter_retirado TEXT;
  `)

  // Ponto Focal e Backoffice não usam Agenda de férias obrigatória.
  await query(`
    UPDATE users
    SET vacation_required_since = NULL
    WHERE REPLACE(REPLACE(TRIM(COALESCE(work_subtype, '')), '–', '-'), '—', '-') IN (
      'Lavratura de TOI - Ponto Focal',
      'Lavratura de TOI - Backoffice'
    );
  `)

  await query(`
    ALTER TABLE meter_schedules
      ADD COLUMN IF NOT EXISTS delay_justification TEXT NOT NULL DEFAULT '';
  `)

  await query(`
    ALTER TABLE meter_schedules
      ADD COLUMN IF NOT EXISTS delay_dismissed_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS delay_dismissed_by TEXT,
      ADD COLUMN IF NOT EXISTS delay_dismissed_days INTEGER;
  `)

  // Responsável de CSD assume o perfil Ponto Focal.
  await query(`
    UPDATE users
    SET work_subtype = 'Lavratura de TOI - Ponto Focal',
        access_areas = '["Equipe de campo"]'::jsonb,
        vacation_required_since = NULL
    WHERE id IN (
      SELECT DISTINCT responsible_user_id
      FROM csds
      WHERE responsible_user_id IS NOT NULL
    )
      AND role <> 'admin'
      AND approval_status = 'approved'
      AND TRIM(job_title) <> 'Gestor'
      AND TRIM(COALESCE(work_subtype, '')) NOT IN (
        'Responsável por célula',
        'Responsável por sub-célula',
        'Responsável de célula',
        'Responsável de área',
        'Área',
        'Sub-área',
        'Processos específicos'
      )
      AND REPLACE(REPLACE(TRIM(COALESCE(work_subtype, '')), '–', '-'), '—', '-')
        <> 'Lavratura de TOI - Ponto Focal'
  `)

  await query(`
    CREATE TABLE IF NOT EXISTS meter_inspection_photos (
      id TEXT PRIMARY KEY,
      meter_schedule_id TEXT NOT NULL REFERENCES meter_schedules(id) ON DELETE CASCADE,
      file_name TEXT NOT NULL DEFAULT '',
      photo_data TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by_user_id TEXT REFERENCES users(id)
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_meter_inspection_photos_schedule
      ON meter_inspection_photos (meter_schedule_id, created_at DESC)
  `)

  await query(`
    ALTER TABLE meter_schedules
      ADD COLUMN IF NOT EXISTS inspection_wpa_meter TEXT,
      ADD COLUMN IF NOT EXISTS inspection_wpa_lacre TEXT,
      ADD COLUMN IF NOT EXISTS inspection_wpa_cover_seal TEXT,
      ADD COLUMN IF NOT EXISTS inspection_wpa_reading TEXT,
      ADD COLUMN IF NOT EXISTS inspection_schedule_lacre TEXT,
      ADD COLUMN IF NOT EXISTS inspection_schedule_meter TEXT,
      ADD COLUMN IF NOT EXISTS inspection_observations TEXT NOT NULL DEFAULT '';
  `)

  await query(`
    ALTER TABLE meter_inspection_documents
      ADD COLUMN IF NOT EXISTS extracted_client TEXT;
    ALTER TABLE meter_inspection_documents
      ADD COLUMN IF NOT EXISTS extracted_observations TEXT;
  `)

  await query(`
    ALTER TABLE meter_inspection_documents
      ADD COLUMN IF NOT EXISTS extracted_fields_manual BOOLEAN NOT NULL DEFAULT FALSE;
  `)

  await query(`
    CREATE TABLE IF NOT EXISTS toi_schedule_deviations (
      id TEXT PRIMARY KEY,
      meter_schedule_id TEXT NOT NULL REFERENCES meter_schedules(id) ON DELETE CASCADE,
      meter TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'schedule_date_mismatch',
      description TEXT NOT NULL,
      scheduled_label TEXT NOT NULL,
      document_label TEXT NOT NULL,
      previous_scheduled_at TIMESTAMPTZ NOT NULL,
      adjusted_scheduled_at TIMESTAMPTZ NOT NULL,
      collaborator1_name TEXT NOT NULL DEFAULT '',
      collaborator1_registration TEXT NOT NULL DEFAULT '',
      collaborator2_name TEXT NOT NULL DEFAULT '',
      collaborator2_registration TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by_user_id TEXT REFERENCES users(id)
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_toi_schedule_deviations_created
      ON toi_schedule_deviations (created_at DESC)
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_toi_schedule_deviations_collab
      ON toi_schedule_deviations (collaborator1_registration, collaborator2_registration)
  `)
  await query(`
    ALTER TABLE toi_schedule_deviations
      ADD COLUMN IF NOT EXISTS physically_adjusted_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS physically_adjusted_by_user_id TEXT REFERENCES users(id)
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_toi_schedule_deviations_physical
      ON toi_schedule_deviations (physically_adjusted_at DESC)
  `)

  await query(`
    INSERT INTO toi_schedule_deviations (
      id, meter_schedule_id, meter, kind, description,
      scheduled_label, document_label, previous_scheduled_at, adjusted_scheduled_at,
      collaborator1_name, collaborator1_registration,
      collaborator2_name, collaborator2_registration, created_by_user_id, created_at
    )
    SELECT
      'resched-audit-' || a.id::text,
      a.entity_id,
      COALESCE(NULLIF(a.metadata->>'meter', ''), ms.meter),
      'schedule_date_mismatch',
      'Reagendamento da data de ensaio. Justificativa: '
        || COALESCE(a.metadata->>'justification', '')
        || '. Responsável: '
        || COALESCE(NULLIF(a.metadata->>'changedBy', ''), NULLIF(u.name, ''), a.user_registration, 'não identificado')
        || '.',
      COALESCE(NULLIF(a.metadata->>'previousScheduledAtLabel', ''), ''),
      COALESCE(NULLIF(a.metadata->>'newScheduledAtLabel', ''), ''),
      (a.metadata->>'previousScheduledAt')::timestamptz,
      (a.metadata->>'newScheduledAt')::timestamptz,
      COALESCE(ms.toi_collaborator1_name, ''),
      COALESCE(ms.toi_collaborator1_registration, ''),
      COALESCE(ms.toi_collaborator2_name, ''),
      COALESCE(ms.toi_collaborator2_registration, ''),
      a.user_id,
      a.occurred_at
    FROM audit_logs a
    JOIN meter_schedules ms ON ms.id = a.entity_id
    LEFT JOIN users u ON u.id = a.user_id
    WHERE a.entity_type = 'meter_schedule'
      AND a.summary ILIKE '%reagendado de%'
      AND COALESCE(a.metadata->>'previousScheduledAt', '') <> ''
      AND COALESCE(a.metadata->>'newScheduledAt', '') <> ''
      AND NOT EXISTS (
        SELECT 1
        FROM toi_schedule_deviations d
        WHERE d.meter_schedule_id = a.entity_id
          AND d.kind = 'schedule_date_mismatch'
          AND d.previous_scheduled_at = (a.metadata->>'previousScheduledAt')::timestamptz
          AND d.adjusted_scheduled_at = (a.metadata->>'newScheduledAt')::timestamptz
      )
  `)

  await query(`
    UPDATE users
    SET access_areas = access_areas || '["Usuários"]'::jsonb
    WHERE approval_status = 'approved'
      AND work_area = 'Medição'
      AND REPLACE(REPLACE(TRIM(COALESCE(work_subtype, '')), '–', '-'), '—', '-') = 'Laboratório de Medição'
      AND NOT COALESCE(access_areas, '[]'::jsonb) @> '["Usuários"]'::jsonb
  `)

  await query(`
    UPDATE users
    SET access_areas = access_areas || '["Usuários"]'::jsonb
    WHERE approval_status = 'approved'
      AND work_area = 'Telemedição'
      AND REPLACE(REPLACE(TRIM(COALESCE(work_subtype, '')), '–', '-'), '—', '-') = 'Backoffice'
      AND NOT COALESCE(access_areas, '[]'::jsonb) @> '["Usuários"]'::jsonb
  `)

  await query(`
    ALTER TABLE meter_schedules
      ADD COLUMN IF NOT EXISTS installation_wrong BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS previous_installation TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS installation_corrected_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS installation_corrected_by_user_id TEXT REFERENCES users(id),
      ADD COLUMN IF NOT EXISTS toi_wrong BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS previous_toi TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS toi_corrected_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS toi_corrected_by_user_id TEXT REFERENCES users(id),
      ADD COLUMN IF NOT EXISTS note_wrong BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS previous_note TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS note_corrected_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS note_corrected_by_user_id TEXT REFERENCES users(id),
      ADD COLUMN IF NOT EXISTS csd_wrong BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS previous_csd TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS csd_corrected_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS csd_corrected_by_user_id TEXT REFERENCES users(id)
  `)

  await query(`
    ALTER TABLE meter_inspection_documents
      ADD COLUMN IF NOT EXISTS extracted_cover_seal_2 TEXT;
  `)

  await query(`
    ALTER TABLE meter_schedules
      ADD COLUMN IF NOT EXISTS inspection_wpa_cover_seal_2 TEXT;
  `)

  await query(`
    ALTER TABLE meter_schedules
      ADD COLUMN IF NOT EXISTS inspection_analysis_completed_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS inspection_analysis_completed_by_user_id TEXT REFERENCES users(id);
  `)

  await query(`
    ALTER TABLE meter_schedules
      ADD COLUMN IF NOT EXISTS inspection_analysis_block_reason TEXT,
      ADD COLUMN IF NOT EXISTS inspection_analysis_blocked_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS inspection_analysis_blocked_by_user_id TEXT REFERENCES users(id);
  `)

  await query(`
    ALTER TABLE meter_schedules
      ADD COLUMN IF NOT EXISTS inspection_csm_physical_only BOOLEAN NOT NULL DEFAULT FALSE;
  `)

  await ensureFillingDeviationsFromSchedules()

  await query(
    `UPDATE toi_schedule_deviations
     SET description = $1,
         scheduled_label = CASE
           WHEN TRIM(scheduled_label) = 'Não agendado em campo' THEN $2
           ELSE scheduled_label
         END
     WHERE kind = $3`,
    [
      'Medidor não agendado no ato da inspeção',
      'Não agendado no ato da inspeção',
      'lab_passive_schedule',
    ],
  )

  await query(`
    CREATE TABLE IF NOT EXISTS irregularity_codes (
      id SERIAL PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `)

  await query(`
    ALTER TABLE irregularity_codes
      ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT '';
  `)

  await query(`
    UPDATE irregularity_codes
    SET name = description
    WHERE TRIM(name) = '' AND TRIM(description) <> '';
  `)

  const { seedIrregularityCodes } = await import('./routes/irregularity-codes.js')
  await seedIrregularityCodes()

  await query(`UPDATE users SET vacation_required_since = NULL WHERE vacation_required_since IS NOT NULL`)

  await query(`ALTER TABLE ratm_laudos ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ`)
  await query(`CREATE SEQUENCE IF NOT EXISTS ratm_laudo_number_seq`)
  await query(`
    CREATE TABLE IF NOT EXISTS ratm_laudo_year_counters (
      year INTEGER PRIMARY KEY,
      last_number INTEGER NOT NULL
    )
  `)

  const ratmNumberFlag = await query<{ key: string }>(
    `SELECT key FROM app_runtime_flags WHERE key = 'ratm_laudo_number_v1'`,
  )
  if (!ratmNumberFlag.rows.length) {
    await query(`
      WITH ordered AS (
        SELECT id, ROW_NUMBER() OVER (ORDER BY created_at, id) AS n
        FROM ratm_laudos
      )
      UPDATE ratm_laudos AS laudo
      SET ratm_number = ordered.n
      FROM ordered
      WHERE laudo.id = ordered.id
    `)
    await query(`
      SELECT setval(
        'ratm_laudo_number_seq',
        GREATEST(COALESCE((SELECT MAX(ratm_number) FROM ratm_laudos), 1), 1),
        (SELECT COUNT(*) > 0 FROM ratm_laudos)
      )
    `)
    await query(`
      UPDATE ratm_laudos AS older
      SET revoked_at = NOW()
      FROM (
        SELECT id,
               ROW_NUMBER() OVER (
                 PARTITION BY LPAD(RIGHT(REGEXP_REPLACE(meter, '[^0-9]', '', 'g'), 8), 8, '0')
                 ORDER BY created_at DESC, id DESC
               ) AS rn
        FROM ratm_laudos
      ) ranked
      WHERE older.id = ranked.id
        AND ranked.rn > 1
        AND older.revoked_at IS NULL
    `)
    await query(`INSERT INTO app_runtime_flags (key) VALUES ('ratm_laudo_number_v1')`)
  }

  await query(`
    INSERT INTO ratm_laudo_year_counters (year, last_number)
    SELECT EXTRACT(YEAR FROM created_at AT TIME ZONE 'America/Sao_Paulo')::int AS year,
           MAX(ratm_number) AS last_number
    FROM ratm_laudos
    GROUP BY 1
    ON CONFLICT (year) DO UPDATE
    SET last_number = GREATEST(ratm_laudo_year_counters.last_number, EXCLUDED.last_number)
  `)

  const meterKeySql = (column: string) =>
    `LPAD(RIGHT(REGEXP_REPLACE(${column}, '[^0-9]', '', 'g'), 8), 8, '0')`
  await query(`
    UPDATE meter_registry AS registry
    SET status = 'Aprovado', trail_step = 'Sucata'
    WHERE EXISTS (
      SELECT 1
      FROM ratm_laudos AS laudo
      WHERE laudo.revoked_at IS NULL
        AND laudo.status = 'Aprovado'
        AND ${meterKeySql('laudo.meter')} = ${meterKeySql('registry.meter')}
    )
  `)
  await query(`
    UPDATE meter_schedules AS schedule
    SET trail_step = 'Sucata'
    WHERE EXISTS (
      SELECT 1
      FROM ratm_laudos AS laudo
      WHERE laudo.revoked_at IS NULL
        AND laudo.status = 'Aprovado'
        AND ${meterKeySql('laudo.meter')} = ${meterKeySql('schedule.meter')}
    )
  `)
  await query(`
    UPDATE meter_registry AS registry
    SET status = 'Ensaiado', trail_step = 'Aprovação de RATM'
    WHERE registry.status IS DISTINCT FROM 'Aprovado'
      AND EXISTS (
        SELECT 1
        FROM ratm_laudos AS laudo
        WHERE laudo.revoked_at IS NULL
          AND laudo.status = 'Pendente'
          AND ${meterKeySql('laudo.meter')} = ${meterKeySql('registry.meter')}
      )
      AND NOT EXISTS (
        SELECT 1
        FROM ratm_laudos AS laudo
        WHERE laudo.revoked_at IS NULL
          AND laudo.status = 'Aprovado'
          AND ${meterKeySql('laudo.meter')} = ${meterKeySql('registry.meter')}
      )
  `)
  await query(`
    UPDATE meter_schedules AS schedule
    SET trail_step = 'Aprovação de RATM'
    WHERE BTRIM(schedule.trail_step) IS DISTINCT FROM 'Sucata'
      AND EXISTS (
        SELECT 1
        FROM ratm_laudos AS laudo
        WHERE laudo.revoked_at IS NULL
          AND laudo.status = 'Pendente'
          AND ${meterKeySql('laudo.meter')} = ${meterKeySql('schedule.meter')}
      )
      AND NOT EXISTS (
        SELECT 1
        FROM ratm_laudos AS laudo
        WHERE laudo.revoked_at IS NULL
          AND laudo.status = 'Aprovado'
          AND ${meterKeySql('laudo.meter')} = ${meterKeySql('schedule.meter')}
      )
  `)

  const demmCsdAlignFlag = await query<{ key: string }>(
    `SELECT key FROM app_runtime_flags WHERE key = 'demm_csd_align_v1'`,
  )
  if (!demmCsdAlignFlag.rows.length) {
    try {
      await alignSchedulesCsdFromExistingDemms()
      await query(`INSERT INTO app_runtime_flags (key) VALUES ('demm_csd_align_v1')`)
    } catch (error) {
      console.error('Não foi possível alinhar o CSD dos agendamentos às DEMMs existentes.', error)
    }
  }

  await query(`
    CREATE TABLE IF NOT EXISTS standard_certificates (
      id SERIAL PRIMARY KEY,
      asset_number TEXT NOT NULL,
      serial TEXT NOT NULL,
      model TEXT NOT NULL,
      manufacturer TEXT NOT NULL,
      accuracy_class TEXT NOT NULL,
      certificate_number TEXT NOT NULL,
      certificate_type TEXT NOT NULL,
      calibrated_on DATE,
      valid_until DATE NOT NULL,
      preventive_block_on DATE,
      pdf TEXT NOT NULL,
      pdf_name TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    ALTER TABLE standard_certificates
      ADD COLUMN IF NOT EXISTS certificate_type TEXT NOT NULL DEFAULT 'Padrão'
  `)
  await query(`
    ALTER TABLE standard_certificates
      ADD COLUMN IF NOT EXISTS calibrated_on DATE
  `)
  await query(`
    ALTER TABLE standard_certificates
      ADD COLUMN IF NOT EXISTS preventive_block_on DATE
  `)
  await query(`
    ALTER TABLE standard_certificates
      ADD COLUMN IF NOT EXISTS preventive_block_months INTEGER
  `)
  await query(`
    UPDATE standard_certificates
    SET preventive_block_months = (
      (EXTRACT(YEAR FROM age(valid_until, preventive_block_on))::int * 12)
      + EXTRACT(MONTH FROM age(valid_until, preventive_block_on))::int
    )
    WHERE preventive_block_months IS NULL
      AND preventive_block_on IS NOT NULL
      AND preventive_block_on <= valid_until
      AND (
        (EXTRACT(YEAR FROM age(valid_until, preventive_block_on))::int * 12)
        + EXTRACT(MONTH FROM age(valid_until, preventive_block_on))::int
      ) BETWEEN 1 AND 36
  `)

  await query(`
    CREATE TABLE IF NOT EXISTS ratm_assay_drafts (
      meter_key TEXT PRIMARY KEY,
      form_data JSONB NOT NULL,
      updated_by_user_id TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await query(`
    CREATE TABLE IF NOT EXISTS alinhamento_medidor_referencia (
      id TEXT PRIMARY KEY,
      fabricante TEXT NOT NULL DEFAULT '',
      modelo TEXT NOT NULL DEFAULT '',
      classe TEXT NOT NULL DEFAULT '',
      tensao_nominal TEXT NOT NULL DEFAULT '',
      corrente_nominal TEXT NOT NULL DEFAULT '',
      frequencia TEXT NOT NULL DEFAULT '',
      kh_ke TEXT NOT NULL DEFAULT '',
      portaria_inmetro TEXT NOT NULL DEFAULT '',
      numero_serie TEXT NOT NULL DEFAULT '',
      updated_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS alinhamento_equipamentos (
      id TEXT PRIMARY KEY,
      identificacao TEXT NOT NULL,
      codigo TEXT NOT NULL,
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_alinhamento_equipamentos_codigo
      ON alinhamento_equipamentos (codigo)
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS alinhamento_medicoes (
      id TEXT PRIMARY KEY,
      equipamento_id TEXT NOT NULL REFERENCES alinhamento_equipamentos(id) ON DELETE CASCADE,
      ano INTEGER NOT NULL,
      mes INTEGER NOT NULL CHECK (mes BETWEEN 1 AND 12),
      em_manutencao BOOLEAN NOT NULL DEFAULT FALSE,
      updated_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (equipamento_id, ano, mes)
    )
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS alinhamento_medicao_posicoes (
      medicao_id TEXT NOT NULL REFERENCES alinhamento_medicoes(id) ON DELETE CASCADE,
      posicao INTEGER NOT NULL CHECK (posicao BETWEEN 1 AND 10),
      nominal NUMERIC NOT NULL,
      indutiva NUMERIC NOT NULL,
      pequena NUMERIC NOT NULL,
      PRIMARY KEY (medicao_id, posicao)
    )
  `)

  await seedAlinhamentoPadroes()

  await query(`
    CREATE INDEX IF NOT EXISTS idx_meter_registry_meter_norm
      ON meter_registry ((LPAD(RIGHT(REGEXP_REPLACE(meter, '[^0-9]', '', 'g'), 8), 8, '0')))
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_meter_schedules_meter_norm
      ON meter_schedules ((LPAD(RIGHT(REGEXP_REPLACE(meter, '[^0-9]', '', 'g'), 8), 8, '0')))
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_ratm_laudos_meter_norm
      ON ratm_laudos ((LPAD(RIGHT(REGEXP_REPLACE(meter, '[^0-9]', '', 'g'), 8), 8, '0')))
      WHERE revoked_at IS NULL
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_demm_documents_meter_norm
      ON demm_documents ((LPAD(RIGHT(REGEXP_REPLACE(meter, '[^0-9]', '', 'g'), 8), 8, '0')))
      WHERE rejected_at IS NULL
  `)

  await query(`ALTER TABLE ratm_laudos ADD COLUMN IF NOT EXISTS approved_by_user_id TEXT`)
  await query(`ALTER TABLE ratm_laudos ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ`)
  await query(`
    UPDATE ratm_laudos AS laudo
    SET approved_by_user_id = log.user_id,
        approved_at = log.occurred_at
    FROM (
      SELECT DISTINCT ON (entity_id) entity_id, user_id, occurred_at
      FROM audit_logs
      WHERE action = 'approve'
        AND entity_type = 'ratm_laudo'
        AND entity_id IS NOT NULL
      ORDER BY entity_id, occurred_at DESC
    ) AS log
    WHERE laudo.id = log.entity_id
      AND laudo.status = 'Aprovado'
      AND laudo.approved_at IS NULL
  `)

  await ensureMeterRegistryFromSchedules()

  await query(`
    UPDATE toi_schedule_deviations AS deviation
    SET collaborator1_name = CASE
          WHEN BTRIM(COALESCE(schedule.toi_collaborator1_registration, '')) <> ''
            OR BTRIM(COALESCE(schedule.toi_collaborator2_registration, '')) <> ''
          THEN COALESCE(schedule.toi_collaborator1_name, '')
          ELSE COALESCE(creator.name, '')
        END,
        collaborator1_registration = CASE
          WHEN BTRIM(COALESCE(schedule.toi_collaborator1_registration, '')) <> ''
            OR BTRIM(COALESCE(schedule.toi_collaborator2_registration, '')) <> ''
          THEN COALESCE(schedule.toi_collaborator1_registration, '')
          ELSE COALESCE(creator.registration, '')
        END,
        collaborator2_name = CASE
          WHEN BTRIM(COALESCE(schedule.toi_collaborator1_registration, '')) <> ''
            OR BTRIM(COALESCE(schedule.toi_collaborator2_registration, '')) <> ''
          THEN COALESCE(schedule.toi_collaborator2_name, '')
          ELSE COALESCE(schedule.partner_name, '')
        END,
        collaborator2_registration = CASE
          WHEN BTRIM(COALESCE(schedule.toi_collaborator1_registration, '')) <> ''
            OR BTRIM(COALESCE(schedule.toi_collaborator2_registration, '')) <> ''
          THEN COALESCE(schedule.toi_collaborator2_registration, '')
          ELSE COALESCE(schedule.partner_registration, '')
        END
    FROM meter_schedules AS schedule
    LEFT JOIN users AS creator ON creator.id = schedule.created_by_user_id
    WHERE deviation.meter_schedule_id = schedule.id
      AND BTRIM(COALESCE(deviation.collaborator1_name, '')) = ''
      AND BTRIM(COALESCE(deviation.collaborator1_registration, '')) = ''
      AND BTRIM(COALESCE(deviation.collaborator2_name, '')) = ''
      AND BTRIM(COALESCE(deviation.collaborator2_registration, '')) = ''
  `)

  await query(`
    CREATE TABLE IF NOT EXISTS analisador_tensao_ensaio_aprovacoes (
      ensaio_id TEXT NOT NULL,
      analisador_id TEXT NOT NULL REFERENCES analisadores_tensao(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('Aprovado', 'Reprovado')),
      justification TEXT NOT NULL DEFAULT '',
      decided_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (ensaio_id, analisador_id)
    )
  `)

  await query(`
    UPDATE meter_registry AS registry
    SET status = 'Agendado', trail_step = 'Entrada de medidores'
    WHERE registry.received_at IS NULL
      AND BTRIM(COALESCE(registry.status, '')) = 'Recebido'
      AND BTRIM(COALESCE(registry.trail_step, '')) = 'Ensaiar'
      AND EXISTS (
        SELECT 1
        FROM (
          SELECT DISTINCT ON (LPAD(RIGHT(REGEXP_REPLACE(ms.meter, '[^0-9]', '', 'g'), 8), 8, '0'))
                 ms.trail_step,
                 ms.received_at,
                 LPAD(RIGHT(REGEXP_REPLACE(ms.meter, '[^0-9]', '', 'g'), 8), 8, '0') AS norm
          FROM meter_schedules ms
          WHERE ms.delay_dismissed_at IS NULL
          ORDER BY LPAD(RIGHT(REGEXP_REPLACE(ms.meter, '[^0-9]', '', 'g'), 8), 8, '0'),
                   ms.created_at DESC
        ) latest
        WHERE latest.norm = LPAD(RIGHT(REGEXP_REPLACE(registry.meter, '[^0-9]', '', 'g'), 8), 8, '0')
          AND latest.received_at IS NULL
          AND BTRIM(COALESCE(latest.trail_step, '')) = 'Entrada de medidores'
      )
  `)

  await query(`
    UPDATE meter_registry
    SET status = 'Agendado', trail_step = 'Entrada de medidores'
    WHERE received_at IS NULL
      AND BTRIM(COALESCE(status, '')) = 'Recebido'
  `)
  await query(`
    UPDATE meter_schedules
    SET trail_step = 'Entrada de medidores'
    WHERE received_at IS NULL
      AND delay_dismissed_at IS NULL
      AND BTRIM(COALESCE(trail_step, '')) = 'Ensaiar'
  `)

  await query(`
    CREATE TABLE IF NOT EXISTS gc_ensaios (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT '',
      operator_name TEXT NOT NULL DEFAULT '',
      source_file TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL
    )
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS gc_ensaio_medidores (
      id TEXT PRIMARY KEY,
      ensaio_id TEXT NOT NULL REFERENCES gc_ensaios(id) ON DELETE CASCADE,
      meter TEXT NOT NULL,
      meter_name TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0,
      validation TEXT NOT NULL DEFAULT '',
      tests JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_gc_ensaio_medidores_ensaio
    ON gc_ensaio_medidores (ensaio_id)
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS gc_lacres (
      meter TEXT PRIMARY KEY,
      seal1 TEXT NOT NULL DEFAULT '',
      seal2 TEXT NOT NULL DEFAULT '',
      source_file TEXT NOT NULL DEFAULT '',
      imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      imported_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL
    )
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS gc_fotos (
      id TEXT PRIMARY KEY,
      ensaio_medidor_id TEXT NOT NULL REFERENCES gc_ensaio_medidores(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('medidor', 'tampa', 'extra')),
      file_name TEXT NOT NULL DEFAULT '',
      data_url TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      UNIQUE (ensaio_medidor_id, kind)
    )
  `)
  await query(`
    CREATE TABLE IF NOT EXISTS gc_destinacoes (
      id TEXT PRIMARY KEY,
      client_name TEXT NOT NULL DEFAULT '',
      installation TEXT NOT NULL DEFAULT '',
      ns TEXT NOT NULL DEFAULT '',
      meter TEXT NOT NULL,
      calibrated_on TEXT NOT NULL DEFAULT '',
      simplified TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      voltage TEXT NOT NULL DEFAULT '',
      rtp TEXT NOT NULL DEFAULT '',
      rtc TEXT NOT NULL DEFAULT '',
      max_demand TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      remotas TEXT NOT NULL DEFAULT '',
      remote_collection TEXT NOT NULL DEFAULT '',
      withdrawn_by_note TEXT NOT NULL DEFAULT '',
      source_file TEXT NOT NULL DEFAULT '',
      withdrawal_status TEXT NOT NULL DEFAULT 'disponivel'
        CHECK (withdrawal_status IN ('disponivel', 'aguardando_sab', 'retirada')),
      signature_data TEXT NOT NULL DEFAULT '',
      signer_name TEXT NOT NULL DEFAULT '',
      signed_at TIMESTAMPTZ,
      signed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      released_at TIMESTAMPTZ,
      released_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      released_by_name TEXT NOT NULL DEFAULT '',
      withdrawn_at TIMESTAMPTZ,
      imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      imported_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_gc_destinacoes_meter ON gc_destinacoes (meter)
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS idx_gc_destinacoes_imported ON gc_destinacoes (imported_at DESC)
  `)
  await corrigirCertificadosVm100800()
  await cadastrarAnalisadoresFaltantes()
  await completarTresDigitosCertificado()
  await corrigirCertificado100182000()
}

/** O 100182000 é o 201. O 2001 foi um número lido a mais na planilha editável. */
async function corrigirCertificado100182000() {
  const ocupado = await query(
    `SELECT 1
     FROM analisadores_tensao
     WHERE btrim(numero_serie) <> '100182000'
       AND (
         split_part(identificacao_laudo, '/', 2) ~ '^0*201$'
         OR split_part(identificacao_laudo_base, '/', 2) ~ '^0*201$'
       )
     LIMIT 1`,
  )
  if (ocupado.rows.length) return

  await query(
    `UPDATE analisadores_tensao
     SET identificacao_laudo = regexp_replace(identificacao_laudo, '/2001$', '/201'),
         identificacao_laudo_base = regexp_replace(identificacao_laudo_base, '/2001$', '/201')
     WHERE btrim(numero_serie) = '100182000'
       AND (identificacao_laudo ~ '/2001$' OR identificacao_laudo_base ~ '/2001$')`,
  )
  await query(
    `UPDATE analisador_tensao_ensaio_medicoes m
     SET identificacao_laudo = regexp_replace(m.identificacao_laudo, '/2001$', '/201')
     FROM analisadores_tensao a
     WHERE m.analisador_id = a.id
       AND btrim(a.numero_serie) = '100182000'
       AND m.identificacao_laudo ~ '/2001$'`,
  )
}

async function completarTresDigitosCertificado() {
  const sql = (column: string) => `
    ${column} = regexp_replace(${column}, '/[0-9]+$', '') || '/' || lpad(split_part(${column}, '/', 2), 3, '0')
  `
  const where = (column: string) => `${column} ~ '^VM[0-9]+_[0-9]{4}/[0-9]{1,2}$'`
  await query(`
    UPDATE analisadores_tensao
    SET ${sql('identificacao_laudo')}
    WHERE ${where('identificacao_laudo')}
  `)
  await query(`
    UPDATE analisadores_tensao
    SET ${sql('identificacao_laudo_base')}
    WHERE ${where('identificacao_laudo_base')}
  `)
  await query(`
    UPDATE analisador_tensao_ensaio_medicoes
    SET ${sql('identificacao_laudo')}
    WHERE ${where('identificacao_laudo')}
  `)
}

/** Primeira calibração VM1_2024; a deste ano segue VM2_2026, com o mesmo número. Não mexe na aprovação. */
async function corrigirCertificadosVm100800() {
  await query(`
    UPDATE analisador_tensao_ensaio_medicoes m
    SET identificacao_laudo = CASE
      WHEN btrim(m.identificacao_laudo) = v.antigo THEN v.vm_2026
      WHEN (m.created_at AT TIME ZONE 'America/Sao_Paulo') >= TIMESTAMP '2026-01-01' THEN v.vm_2026
      ELSE v.vm_2024
    END
    FROM analisadores_tensao a
    JOIN (VALUES
      ('100800126', 'VM2_2026/210', 'VM1_2024/210', '145107'),
      ('100800127', 'VM2_2026/211', 'VM1_2024/211', '145108'),
      ('100800128', 'VM2_2026/212', 'VM1_2024/212', '145109'),
      ('100800129', 'VM2_2026/213', 'VM1_2024/213', '145110'),
      ('100800130', 'VM2_2026/214', 'VM1_2024/214', '145111'),
      ('100800131', 'VM2_2026/215', 'VM1_2024/215', '145112'),
      ('100800132', 'VM2_2026/216', 'VM1_2024/216', '145113'),
      ('100800133', 'VM2_2026/217', 'VM1_2024/217', '145114'),
      ('100800134', 'VM2_2026/218', 'VM1_2024/218', '145115'),
      ('100800135', 'VM2_2026/219', 'VM1_2024/219', '145116'),
      ('100800136', 'VM2_2026/220', 'VM1_2024/220', '145117'),
      ('100800137', 'VM2_2026/221', 'VM1_2024/221', '145118'),
      ('100800138', 'VM2_2026/222', 'VM1_2024/222', '145119'),
      ('100800139', 'VM2_2026/223', 'VM1_2024/223', '145120'),
      ('100800140', 'VM2_2026/224', 'VM1_2024/224', '145122'),
      ('100800141', 'VM2_2026/225', 'VM1_2024/225', '145121'),
      ('100800142', 'VM2_2026/226', 'VM1_2024/226', '145123'),
      ('100800143', 'VM2_2026/227', 'VM1_2024/227', '145125'),
      ('100800144', 'VM2_2026/228', 'VM1_2024/228', '145124'),
      ('100800145', 'VM2_2026/229', 'VM1_2024/229', '145127')
    ) AS v(serie, vm_2026, vm_2024, antigo) ON btrim(a.numero_serie) = v.serie
    WHERE m.analisador_id = a.id
      AND btrim(m.identificacao_laudo) IS DISTINCT FROM CASE
        WHEN btrim(m.identificacao_laudo) = v.antigo THEN v.vm_2026
        WHEN (m.created_at AT TIME ZONE 'America/Sao_Paulo') >= TIMESTAMP '2026-01-01' THEN v.vm_2026
        ELSE v.vm_2024
      END
      AND (
        btrim(m.identificacao_laudo) IN ('', v.antigo, v.vm_2024, v.vm_2026)
        OR btrim(m.identificacao_laudo) !~ '^VM[0-9]+_[0-9]{4}/[0-9]+$'
      )
  `)
  await query(`
    UPDATE analisadores_tensao a
    SET identificacao_laudo = COALESCE(ultimo.laudo, v.vm_2026),
        identificacao_laudo_base = CASE
          WHEN btrim(a.identificacao_laudo_base) IN ('', v.antigo)
            OR btrim(a.identificacao_laudo_base) !~ '^VM[0-9]+_[0-9]{4}/[0-9]+$'
          THEN v.vm_2024
          ELSE a.identificacao_laudo_base
        END
    FROM (VALUES
      ('100800126', 'VM2_2026/210', 'VM1_2024/210', '145107'),
      ('100800127', 'VM2_2026/211', 'VM1_2024/211', '145108'),
      ('100800128', 'VM2_2026/212', 'VM1_2024/212', '145109'),
      ('100800129', 'VM2_2026/213', 'VM1_2024/213', '145110'),
      ('100800130', 'VM2_2026/214', 'VM1_2024/214', '145111'),
      ('100800131', 'VM2_2026/215', 'VM1_2024/215', '145112'),
      ('100800132', 'VM2_2026/216', 'VM1_2024/216', '145113'),
      ('100800133', 'VM2_2026/217', 'VM1_2024/217', '145114'),
      ('100800134', 'VM2_2026/218', 'VM1_2024/218', '145115'),
      ('100800135', 'VM2_2026/219', 'VM1_2024/219', '145116'),
      ('100800136', 'VM2_2026/220', 'VM1_2024/220', '145117'),
      ('100800137', 'VM2_2026/221', 'VM1_2024/221', '145118'),
      ('100800138', 'VM2_2026/222', 'VM1_2024/222', '145119'),
      ('100800139', 'VM2_2026/223', 'VM1_2024/223', '145120'),
      ('100800140', 'VM2_2026/224', 'VM1_2024/224', '145122'),
      ('100800141', 'VM2_2026/225', 'VM1_2024/225', '145121'),
      ('100800142', 'VM2_2026/226', 'VM1_2024/226', '145123'),
      ('100800143', 'VM2_2026/227', 'VM1_2024/227', '145125'),
      ('100800144', 'VM2_2026/228', 'VM1_2024/228', '145124'),
      ('100800145', 'VM2_2026/229', 'VM1_2024/229', '145127')
    ) AS v(serie, vm_2026, vm_2024, antigo)
    LEFT JOIN LATERAL (
      SELECT m.identificacao_laudo AS laudo
      FROM analisador_tensao_ensaio_medicoes m
      JOIN analisadores_tensao a2 ON a2.id = m.analisador_id
      WHERE btrim(a2.numero_serie) = v.serie
        AND btrim(m.identificacao_laudo) <> ''
      ORDER BY m.created_at DESC
      LIMIT 1
    ) ultimo ON TRUE
    WHERE btrim(a.numero_serie) = v.serie
      AND (
        btrim(a.identificacao_laudo) IS DISTINCT FROM COALESCE(ultimo.laudo, v.vm_2026)
        OR btrim(a.identificacao_laudo_base) IN ('', v.antigo)
        OR btrim(a.identificacao_laudo_base) !~ '^VM[0-9]+_[0-9]{4}/[0-9]+$'
      )
  `)

  await query(`
    CREATE TABLE IF NOT EXISTS inventario_scans (
      id TEXT PRIMARY KEY,
      month_key TEXT NOT NULL,
      serial TEXT NOT NULL,
      material TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      matched BOOLEAN NOT NULL DEFAULT FALSE,
      created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_inventario_scans_month_serial
      ON inventario_scans (month_key, lower(serial))
  `)

  const testInventoryMonths = ['2026-01', '2026-07']
  const testScanCounts = await query<{ month_key: string; total: string }>(
    `SELECT month_key, count(*)::text AS total
     FROM inventario_scans
     WHERE month_key = ANY($1::text[])
     GROUP BY month_key`,
    [testInventoryMonths],
  )
  const monthsWithScans = new Set(
    testScanCounts.rows.filter((row) => Number(row.total) > 0).map((row) => row.month_key),
  )
  const monthsToRemove = testInventoryMonths.filter((monthKey) => !monthsWithScans.has(monthKey))
  if (monthsWithScans.size > 0) {
    console.log(
      `Inventário de teste mantido porque há serialização: ${[...monthsWithScans].join(', ')}.`,
    )
  }
  if (monthsToRemove.length > 0) {
    const removed = await query<{ month_key: string }>(
      `DELETE FROM iq09_exports
       WHERE month_key = ANY($1::text[])
       RETURNING month_key`,
      [monthsToRemove],
    )
    console.log(
      `Inventários de teste removidos: ${removed.rows.map((row) => row.month_key).join(', ') || 'nenhum'}.`,
    )
  }
}
