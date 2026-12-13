const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 15, // Tuned for 2 GB AWS Lightsail instance
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

const SEED_MCQS = [
  {
    book: 'World Studies Vol. 1',
    unit: 'Unit 1: Physical Earth',
    chapter: 'Chapter 1: World Geography',
    unit_topic: 'Rivers & Watersheds',
    question_text: 'Which river carries the largest volume of water by discharge in the world?',
    option_a: 'Nile River',
    option_b: 'Amazon River',
    option_c: 'Yangtze River',
    option_d: 'Mississippi River',
    correct_option: 'B',
    explanation: 'While the Nile is often cited as the longest river, the Amazon River discharges far more water than any other river system on Earth—roughly 20% of all riverine freshwater entering the oceans.',
    tags: ['Book Question', 'General'],
  },
  {
    book: 'World Studies Vol. 1',
    unit: 'Unit 1: Physical Earth',
    chapter: 'Chapter 1: World Geography',
    unit_topic: 'Plate Tectonics',
    question_text: 'The Ring of Fire, responsible for a majority of the world\'s earthquakes and volcanic eruptions, encircles which ocean?',
    option_a: 'Atlantic Ocean',
    option_b: 'Indian Ocean',
    option_c: 'Pacific Ocean',
    option_d: 'Arctic Ocean',
    correct_option: 'C',
    explanation: 'The Pacific Ring of Fire traces tectonic plate boundaries around the rim of the Pacific Ocean, where active subduction zones generate frequent seismic and volcanic activity.',
    tags: ['Past Paper', 'Book Question'],
  },
  {
    book: 'World Studies Vol. 1',
    unit: 'Unit 1: Physical Earth',
    chapter: 'Chapter 1: World Geography',
    unit_topic: 'Climate & Deserts',
    question_text: 'Which desert is the largest non-polar desert in the world?',
    option_a: 'Gobi Desert',
    option_b: 'Kalahari Desert',
    option_c: 'Arabian Desert',
    option_d: 'Sahara Desert',
    correct_option: 'D',
    explanation: 'Excluding the polar deserts of Antarctica and the Arctic, the Sahara in North Africa is the largest desert, covering roughly 9.2 million square kilometers.',
    tags: ['General'],
  },
  {
    book: 'World Studies Vol. 1',
    unit: 'Unit 1: Physical Earth',
    chapter: 'Chapter 1: World Geography',
    unit_topic: 'Mountain Ranges',
    question_text: 'The Andes mountain range stretches along the western edge of which continent?',
    option_a: 'North America',
    option_b: 'South America',
    option_c: 'Asia',
    option_d: 'Europe',
    correct_option: 'B',
    explanation: 'The Andes form the longest continental mountain range in the world, extending about 7,000 kilometers along the western coast of South America.',
    tags: ['Book Question'],
  },
  {
    book: 'World Studies Vol. 1',
    unit: 'Unit 1: Physical Earth',
    chapter: 'Chapter 1: World Geography',
    unit_topic: 'Straits & Canals',
    question_text: 'Which narrow waterway connects the Mediterranean Sea directly to the Atlantic Ocean?',
    option_a: 'Strait of Hormuz',
    option_b: 'Strait of Malacca',
    option_c: 'Strait of Gibraltar',
    option_d: 'Bering Strait',
    correct_option: 'C',
    explanation: 'The Strait of Gibraltar lies between southern Spain and northern Morocco and serves as the natural maritime link between the Mediterranean Sea and the Atlantic Ocean.',
    tags: ['Past Paper'],
  },
  {
    book: 'World Studies Vol. 1',
    unit: 'Unit 1: Physical Earth',
    chapter: 'Chapter 1: World Geography',
    unit_topic: 'Atmosphere',
    question_text: 'In which layer of Earth\'s atmosphere do almost all weather phenomena occur?',
    option_a: 'Troposphere',
    option_b: 'Stratosphere',
    option_c: 'Mesosphere',
    option_d: 'Thermosphere',
    correct_option: 'A',
    explanation: 'The troposphere is the lowest atmospheric layer, containing roughly 75% of the atmosphere\'s mass and almost all of its water vapor, clouds, and weather systems.',
    tags: ['Past Paper', 'General'],
  },
  {
    book: 'Core Sciences Vol. 1',
    unit: 'Unit 2: Mechanics & Energy',
    chapter: 'Chapter 2: Classical Physics',
    unit_topic: 'Laws of Motion',
    question_text: 'According to Newton\'s Second Law of Motion, if the net force on an object doubles while its mass stays constant, its acceleration will:',
    option_a: 'Stay the same',
    option_b: 'Be cut in half',
    option_c: 'Double',
    option_d: 'Quadruple',
    correct_option: 'C',
    explanation: 'Since F = ma, acceleration a = F/m is directly proportional to the net force when mass is constant, so doubling the force doubles the acceleration.',
    tags: ['Book Question', 'Past Paper'],
  },
  {
    book: 'Core Sciences Vol. 1',
    unit: 'Unit 2: Mechanics & Energy',
    chapter: 'Chapter 2: Classical Physics',
    unit_topic: 'Energy & Work',
    question_text: 'What is the SI unit of mechanical work and energy?',
    option_a: 'Watt',
    option_b: 'Newton',
    option_c: 'Joule',
    option_d: 'Pascal',
    correct_option: 'C',
    explanation: 'One joule (J) equals the work done when a force of one newton displaces an object by one meter in the direction of the force.',
    tags: ['General'],
  },
  {
    book: 'Core Sciences Vol. 1',
    unit: 'Unit 2: Mechanics & Energy',
    chapter: 'Chapter 2: Classical Physics',
    unit_topic: 'Waves & Sound',
    question_text: 'Why can sound waves NOT travel through the vacuum of outer space?',
    option_a: 'Space is too cold for vibrations',
    option_b: 'Sound is a mechanical wave requiring a material medium',
    option_c: 'Gravity absorbs all acoustic frequencies',
    option_d: 'Light waves cancel out sound waves in space',
    correct_option: 'B',
    explanation: 'Sound propagates via longitudinal compressions and rarefactions of particles in a medium (solid, liquid, or gas). Without particles in a vacuum, sound cannot propagate.',
    tags: ['Book Question'],
  },
  {
    book: 'Core Sciences Vol. 1',
    unit: 'Unit 3: Electromagnetism & Heat',
    chapter: 'Chapter 2: Classical Physics',
    unit_topic: 'Electricity',
    question_text: 'In a simple DC circuit with a fixed 12 V battery and a 4-ohm resistor, what is the electric current flowing through the resistor?',
    option_a: '0.33 A',
    option_b: '3 A',
    option_c: '8 A',
    option_d: '48 A',
    correct_option: 'B',
    explanation: 'By Ohm\'s Law (I = V / R), dividing 12 volts by 4 ohms gives a current of 3 amperes.',
    tags: ['Past Paper', 'Book Question'],
  },
  {
    book: 'Core Sciences Vol. 1',
    unit: 'Unit 3: Electromagnetism & Heat',
    chapter: 'Chapter 2: Classical Physics',
    unit_topic: 'Optics',
    question_text: 'When a ray of light passes from air into water at an angle, it bends toward the normal. This phenomenon is called:',
    option_a: 'Diffraction',
    option_b: 'Polarization',
    option_c: 'Refraction',
    option_d: 'Dispersion',
    correct_option: 'C',
    explanation: 'Refraction occurs because light slows down when entering a denser optical medium like water, causing the wavefront to change direction toward the normal.',
    tags: ['General'],
  },
  {
    book: 'Core Sciences Vol. 1',
    unit: 'Unit 3: Electromagnetism & Heat',
    chapter: 'Chapter 2: Classical Physics',
    unit_topic: 'Thermodynamics',
    question_text: 'Which mode of heat transfer is primarily responsible for the Sun warming the Earth across empty space?',
    option_a: 'Conduction',
    option_b: 'Convection',
    option_c: 'Radiation',
    option_d: 'Evaporation',
    correct_option: 'C',
    explanation: 'Thermal radiation travels as electromagnetic waves and does not require a physical medium, unlike conduction and convection.',
    tags: ['Past Paper'],
  },
  {
    book: 'Computing Handbook',
    unit: 'Unit 1: Foundations',
    chapter: 'Chapter 3: Computer Science Fundamentals',
    unit_topic: 'Data Structures',
    question_text: 'Which data structure follows the Last-In, First-Out (LIFO) principle?',
    option_a: 'Queue',
    option_b: 'Stack',
    option_c: 'Linked List',
    option_d: 'Hash Table',
    correct_option: 'B',
    explanation: 'A stack pushes new elements onto the top and pops the most recently added element first, following Last-In, First-Out (LIFO) ordering.',
    tags: ['Book Question', 'Past Paper'],
  },
  {
    book: 'Computing Handbook',
    unit: 'Unit 1: Foundations',
    chapter: 'Chapter 3: Computer Science Fundamentals',
    unit_topic: 'Algorithms',
    question_text: 'What is the worst-case time complexity of binary search on a sorted array of n elements?',
    option_a: 'O(1)',
    option_b: 'O(log n)',
    option_c: 'O(n)',
    option_d: 'O(n log n)',
    correct_option: 'B',
    explanation: 'Binary search halves the remaining search space on every comparison, resulting in O(log n) worst-case time complexity.',
    tags: ['Past Paper'],
  },
  {
    book: 'Computing Handbook',
    unit: 'Unit 2: Systems & Web',
    chapter: 'Chapter 3: Computer Science Fundamentals',
    unit_topic: 'Databases',
    question_text: 'In a relational database like PostgreSQL, what is the primary purpose of an index on a table column?',
    option_a: 'To encrypt sensitive column data automatically',
    option_b: 'To speed up data retrieval queries at the cost of extra storage and write overhead',
    option_c: 'To compress text columns into binary blobs',
    option_d: 'To prevent SQL syntax errors during deployment',
    correct_option: 'B',
    explanation: 'Database indexes (such as B-tree or GIN indexes) allow the query planner to locate matching rows quickly without scanning the entire table.',
    tags: ['General', 'Book Question'],
  },
  {
    book: 'Computing Handbook',
    unit: 'Unit 2: Systems & Web',
    chapter: 'Chapter 3: Computer Science Fundamentals',
    unit_topic: 'Networking',
    question_text: 'Which protocol is responsible for translating human-readable domain names (like example.com) into IP addresses?',
    option_a: 'HTTP',
    option_b: 'FTP',
    option_c: 'DNS',
    option_d: 'SMTP',
    correct_option: 'C',
    explanation: 'The Domain Name System (DNS) acts as the internet\'s directory, resolving domain names into numerical IP addresses.',
    tags: ['General'],
  },
  {
    book: 'Computing Handbook',
    unit: 'Unit 2: Systems & Web',
    chapter: 'Chapter 3: Computer Science Fundamentals',
    unit_topic: 'Operating Systems',
    question_text: 'What is the role of swap space on a Linux server with limited RAM?',
    option_a: 'It permanently replaces the primary database storage',
    option_b: 'It provides disk-backed overflow memory when physical RAM is temporarily full',
    option_c: 'It accelerates CPU clock speeds during builds',
    option_d: 'It caches incoming DNS requests for web browsers',
    correct_option: 'B',
    explanation: 'Swap space lets the Linux kernel move inactive memory pages to disk so brief RAM spikes do not trigger Out-of-Memory (OOM) crashes.',
    tags: ['Book Question'],
  },
  {
    book: 'Computing Handbook',
    unit: 'Unit 2: Systems & Web',
    chapter: 'Chapter 3: Computer Science Fundamentals',
    unit_topic: 'Web Security',
    question_text: 'Why should user passwords be stored using a slow adaptive hashing algorithm like bcrypt instead of plain text or raw SHA-256?',
    option_a: 'Bcrypt hashes take less disk space than plain text',
    option_b: 'Bcrypt includes a unique salt and configurable work factor that resists brute-force attacks',
    option_c: 'Bcrypt allows administrators to decrypt and read forgotten passwords',
    option_d: 'Raw SHA-256 cannot hash strings longer than 16 characters',
    correct_option: 'B',
    explanation: 'Bcrypt automatically generates a unique per-password salt and uses a deliberately slow cost factor, making rainbow tables and high-speed GPU brute-force attacks impractical.',
    tags: ['Past Paper', 'General'],
  },
];

async function initDb() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS admins (
        id SERIAL PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        email VARCHAR(180) UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        can_upload BOOLEAN NOT NULL DEFAULT FALSE,
        can_view_data BOOLEAN NOT NULL DEFAULT FALSE,
        can_create_admin BOOLEAN NOT NULL DEFAULT FALSE,
        is_super_admin BOOLEAN NOT NULL DEFAULT FALSE,
        created_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      -- Granular sub-admin permissions upgrade
      ALTER TABLE admins ADD COLUMN IF NOT EXISTS can_manage_bank BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE admins ADD COLUMN IF NOT EXISTS can_create_tests BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE admins ADD COLUMN IF NOT EXISTS can_view_test_results BOOLEAN NOT NULL DEFAULT FALSE;

      CREATE TABLE IF NOT EXISTS learners (
        id SERIAL PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        username VARCHAR(60),
        pin_hash TEXT,
        age INTEGER NOT NULL CHECK (age >= 5 AND age <= 120),
        gender VARCHAR(40) NOT NULL,
        session_token VARCHAR(120) UNIQUE NOT NULL,
        current_streak INTEGER NOT NULL DEFAULT 0,
        best_streak INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE learners ADD COLUMN IF NOT EXISTS username VARCHAR(60);
      ALTER TABLE learners ADD COLUMN IF NOT EXISTS pin_hash TEXT;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_learners_username_lower
        ON learners (LOWER(username))
        WHERE username IS NOT NULL AND username <> '';

      CREATE TABLE IF NOT EXISTS support_requests (
        id SERIAL PRIMARY KEY,
        learner_id INTEGER REFERENCES learners(id) ON DELETE CASCADE,
        username VARCHAR(60) NOT NULL DEFAULT '',
        request_type VARCHAR(40) NOT NULL DEFAULT 'password_reset' CHECK (request_type IN ('password_reset', 'other')),
        message TEXT NOT NULL DEFAULT '',
        status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved')),
        admin_note TEXT NOT NULL DEFAULT '',
        resolved_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        resolved_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS mcqs (
        id SERIAL PRIMARY KEY,
        book VARCHAR(200) NOT NULL DEFAULT '',
        unit VARCHAR(200) NOT NULL DEFAULT '',
        chapter VARCHAR(200) NOT NULL DEFAULT '',
        unit_topic VARCHAR(200) NOT NULL DEFAULT '',
        question_text TEXT NOT NULL,
        option_a TEXT NOT NULL,
        option_b TEXT NOT NULL,
        option_c TEXT NOT NULL,
        option_d TEXT NOT NULL,
        correct_option CHAR(1) NOT NULL CHECK (correct_option IN ('A', 'B', 'C', 'D')),
        explanation TEXT NOT NULL DEFAULT '',
        tags TEXT[] NOT NULL DEFAULT ARRAY['General']::TEXT[],
        status VARCHAR(30) NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'draft')),
        uploaded_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      -- Safe schema upgrade for existing databases created before book/unit columns
      ALTER TABLE mcqs ADD COLUMN IF NOT EXISTS book VARCHAR(200) NOT NULL DEFAULT '';
      ALTER TABLE mcqs ADD COLUMN IF NOT EXISTS unit VARCHAR(200) NOT NULL DEFAULT '';
      ALTER TABLE mcqs ALTER COLUMN book SET DEFAULT '';
      ALTER TABLE mcqs ALTER COLUMN unit SET DEFAULT '';
      ALTER TABLE mcqs ALTER COLUMN chapter SET DEFAULT '';
      ALTER TABLE mcqs ALTER COLUMN unit_topic SET DEFAULT '';

      CREATE TABLE IF NOT EXISTS app_settings (
        key VARCHAR(100) PRIMARY KEY,
        value TEXT NOT NULL DEFAULT ''
      );

      -- Flexible taxonomy table so admins can add unlimited Books, Units, Chapters, Topics, and Tags
      CREATE TABLE IF NOT EXISTS taxonomy (
        id SERIAL PRIMARY KEY,
        kind VARCHAR(30) NOT NULL CHECK (kind IN ('book', 'unit', 'chapter', 'topic', 'tag')),
        name VARCHAR(200) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (kind, name)
      );

      CREATE TABLE IF NOT EXISTS published_tests (
        id SERIAL PRIMARY KEY,
        title VARCHAR(200) NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        book VARCHAR(200) NOT NULL DEFAULT 'ALL',
        unit VARCHAR(200) NOT NULL DEFAULT 'ALL',
        chapter VARCHAR(200) NOT NULL DEFAULT 'ALL',
        unit_topic VARCHAR(200) NOT NULL DEFAULT 'ALL',
        tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        mcq_ids INTEGER[] NOT NULL,
        time_limit_min INTEGER NOT NULL DEFAULT 0,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS test_sessions (
        id SERIAL PRIMARY KEY,
        learner_id INTEGER NOT NULL REFERENCES learners(id) ON DELETE CASCADE,
        mode VARCHAR(20) NOT NULL CHECK (mode IN ('practice', 'test')),
        chapter_filter VARCHAR(200),
        unit_filter VARCHAR(200),
        tag_filter VARCHAR(200),
        total_questions INTEGER NOT NULL DEFAULT 0,
        correct_count INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        completed_at TIMESTAMPTZ
      );

      ALTER TABLE test_sessions ADD COLUMN IF NOT EXISTS published_test_id INTEGER REFERENCES published_tests(id) ON DELETE SET NULL;

      CREATE TABLE IF NOT EXISTS learner_answers (
        id SERIAL PRIMARY KEY,
        session_id INTEGER REFERENCES test_sessions(id) ON DELETE CASCADE,
        learner_id INTEGER NOT NULL REFERENCES learners(id) ON DELETE CASCADE,
        mcq_id INTEGER NOT NULL REFERENCES mcqs(id) ON DELETE CASCADE,
        selected_option CHAR(1) NOT NULL CHECK (selected_option IN ('A', 'B', 'C', 'D')),
        is_correct BOOLEAN NOT NULL,
        answered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE admins ADD COLUMN IF NOT EXISTS can_use_ai BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE admins ADD COLUMN IF NOT EXISTS can_use_bookly_lm BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE admins ADD COLUMN IF NOT EXISTS ai_about_me TEXT NOT NULL DEFAULT '';
      UPDATE admins SET can_use_ai = TRUE WHERE is_super_admin = TRUE AND can_use_ai = FALSE;
      UPDATE admins SET can_use_bookly_lm = TRUE WHERE is_super_admin = TRUE AND can_use_bookly_lm = FALSE;

      CREATE TABLE IF NOT EXISTS ai_personas (
        id SERIAL PRIMARY KEY,
        admin_id INTEGER REFERENCES admins(id) ON DELETE CASCADE,
        name VARCHAR(120) NOT NULL,
        description VARCHAR(240) NOT NULL DEFAULT '',
        system_prompt TEXT NOT NULL DEFAULT '',
        default_model VARCHAR(120) NOT NULL DEFAULT '',
        is_system BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS ai_chats (
        id SERIAL PRIMARY KEY,
        admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
        title VARCHAR(200) NOT NULL DEFAULT 'New Chat',
        persona_id INTEGER REFERENCES ai_personas(id) ON DELETE SET NULL,
        model_id VARCHAR(120) NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS ai_chat_messages (
        id SERIAL PRIMARY KEY,
        chat_id INTEGER NOT NULL REFERENCES ai_chats(id) ON DELETE CASCADE,
        role VARCHAR(20) NOT NULL CHECK (role IN ('user', 'model')),
        content TEXT NOT NULL DEFAULT '',
        model_id VARCHAR(120) NOT NULL DEFAULT '',
        mode VARCHAR(30) NOT NULL DEFAULT 'chat',
        attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
        mcqs JSONB,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE admins ADD COLUMN IF NOT EXISTS ai_memory_enabled BOOLEAN NOT NULL DEFAULT TRUE;

      CREATE TABLE IF NOT EXISTS ai_memories (
        id SERIAL PRIMARY KEY,
        admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
        content TEXT NOT NULL,
        source_chat_id INTEGER REFERENCES ai_chats(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS ai_chat_attachments (
        id SERIAL PRIMARY KEY,
        admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
        chat_id INTEGER NOT NULL REFERENCES ai_chats(id) ON DELETE CASCADE,
        message_id INTEGER REFERENCES ai_chat_messages(id) ON DELETE CASCADE,
        file_name VARCHAR(255) NOT NULL DEFAULT '',
        mime_type VARCHAR(120) NOT NULL DEFAULT 'application/octet-stream',
        size_bytes INTEGER NOT NULL DEFAULT 0,
        data BYTEA NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_ai_chats_admin_updated ON ai_chats (admin_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_chat ON ai_chat_messages (chat_id, id ASC);
      CREATE INDEX IF NOT EXISTS idx_ai_memories_admin ON ai_memories (admin_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_ai_chat_attachments_chat ON ai_chat_attachments (chat_id);

      CREATE TABLE IF NOT EXISTS bookly_notebooks (
        id SERIAL PRIMARY KEY,
        admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
        name VARCHAR(200) NOT NULL,
        default_book VARCHAR(200) NOT NULL DEFAULT '',
        store_name VARCHAR(255) NOT NULL DEFAULT '',
        model_id VARCHAR(120) NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS bookly_sources (
        id SERIAL PRIMARY KEY,
        notebook_id INTEGER NOT NULL REFERENCES bookly_notebooks(id) ON DELETE CASCADE,
        file_name VARCHAR(255) NOT NULL,
        mime_type VARCHAR(120) NOT NULL DEFAULT 'application/pdf',
        size_bytes INTEGER NOT NULL DEFAULT 0,
        part_count INTEGER NOT NULL DEFAULT 1,
        gemini_document_name VARCHAR(255) NOT NULL DEFAULT '',
        status VARCHAR(30) NOT NULL DEFAULT 'ready',
        error_message TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE bookly_sources ADD COLUMN IF NOT EXISTS part_count INTEGER NOT NULL DEFAULT 1;

      CREATE TABLE IF NOT EXISTS bookly_source_parts (
        id SERIAL PRIMARY KEY,
        source_id INTEGER NOT NULL REFERENCES bookly_sources(id) ON DELETE CASCADE,
        part_index INTEGER NOT NULL DEFAULT 1,
        part_label VARCHAR(160) NOT NULL DEFAULT '',
        page_range VARCHAR(60) NOT NULL DEFAULT '',
        start_page INTEGER NOT NULL DEFAULT 1,
        end_page INTEGER NOT NULL DEFAULT 1,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        gemini_document_name VARCHAR(255) NOT NULL DEFAULT '',
        status VARCHAR(30) NOT NULL DEFAULT 'ready',
        error_message TEXT NOT NULL DEFAULT '',
        retry_data BYTEA,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE bookly_source_parts ADD COLUMN IF NOT EXISTS start_page INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE bookly_source_parts ADD COLUMN IF NOT EXISTS end_page INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE bookly_source_parts ADD COLUMN IF NOT EXISTS retry_data BYTEA;

      CREATE TABLE IF NOT EXISTS bookly_messages (
        id SERIAL PRIMARY KEY,
        notebook_id INTEGER NOT NULL REFERENCES bookly_notebooks(id) ON DELETE CASCADE,
        role VARCHAR(20) NOT NULL CHECK (role IN ('user', 'model')),
        content TEXT NOT NULL DEFAULT '',
        model_id VARCHAR(120) NOT NULL DEFAULT '',
        citations JSONB NOT NULL DEFAULT '[]'::jsonb,
        mcqs JSONB,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_bookly_notebooks_admin ON bookly_notebooks (admin_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_bookly_sources_notebook ON bookly_sources (notebook_id, id ASC);
      CREATE INDEX IF NOT EXISTS idx_bookly_source_parts_source ON bookly_source_parts (source_id, part_index ASC);
      CREATE INDEX IF NOT EXISTS idx_bookly_messages_notebook ON bookly_messages (notebook_id, id ASC);

      -- Sparkly (Request-based Student AI Assistant)
      ALTER TABLE learners ADD COLUMN IF NOT EXISTS sparkly_status VARCHAR(20) NOT NULL DEFAULT 'none';
      ALTER TABLE learners ADD COLUMN IF NOT EXISTS sparkly_request_note TEXT NOT NULL DEFAULT '';
      ALTER TABLE learners ADD COLUMN IF NOT EXISTS sparkly_requested_at TIMESTAMPTZ;
      ALTER TABLE learners ADD COLUMN IF NOT EXISTS sparkly_daily_limit INTEGER;

      CREATE TABLE IF NOT EXISTS sparkly_chats (
        id SERIAL PRIMARY KEY,
        learner_id INTEGER NOT NULL REFERENCES learners(id) ON DELETE CASCADE,
        title VARCHAR(200) NOT NULL DEFAULT 'New Chat',
        model_id VARCHAR(120) NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS sparkly_messages (
        id SERIAL PRIMARY KEY,
        chat_id INTEGER NOT NULL REFERENCES sparkly_chats(id) ON DELETE CASCADE,
        role VARCHAR(20) NOT NULL CHECK (role IN ('user', 'model')),
        content TEXT NOT NULL DEFAULT '',
        model_id VARCHAR(120) NOT NULL DEFAULT '',
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS sparkly_attachments (
        id SERIAL PRIMARY KEY,
        chat_id INTEGER NOT NULL REFERENCES sparkly_chats(id) ON DELETE CASCADE,
        message_id INTEGER NOT NULL REFERENCES sparkly_messages(id) ON DELETE CASCADE,
        file_name VARCHAR(255) NOT NULL DEFAULT 'image',
        mime_type VARCHAR(100) NOT NULL DEFAULT 'image/jpeg',
        size_bytes INTEGER NOT NULL DEFAULT 0,
        data BYTEA NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_sparkly_chats_learner ON sparkly_chats (learner_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_sparkly_messages_chat ON sparkly_messages (chat_id, id ASC);
      CREATE INDEX IF NOT EXISTS idx_sparkly_attachments_msg ON sparkly_attachments (message_id);

      INSERT INTO app_settings (key, value) VALUES
        ('sparkly_enabled', 'true'),
        ('sparkly_daily_limit', '20'),
        ('sparkly_model_id', '')
      ON CONFLICT (key) DO NOTHING;

      CREATE TABLE IF NOT EXISTS ai_models (
        id SERIAL PRIMARY KEY,
        model_id VARCHAR(120) UNIQUE NOT NULL,
        display_name VARCHAR(160) NOT NULL,
        is_default BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS fcm_tokens (
        id SERIAL PRIMARY KEY,
        token TEXT UNIQUE NOT NULL,
        role VARCHAR(20) NOT NULL CHECK (role IN ('learner', 'admin')),
        learner_id INTEGER REFERENCES learners(id) ON DELETE CASCADE,
        admin_id INTEGER REFERENCES admins(id) ON DELETE CASCADE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_fcm_tokens_role ON fcm_tokens (role);
      CREATE INDEX IF NOT EXISTS idx_fcm_tokens_learner ON fcm_tokens (learner_id);
      CREATE INDEX IF NOT EXISTS idx_fcm_tokens_admin ON fcm_tokens (admin_id);

      -- Indexes designed for fast filtering & sampling across 50,000+ MCQs
      CREATE INDEX IF NOT EXISTS idx_mcqs_book ON mcqs (book);
      CREATE INDEX IF NOT EXISTS idx_mcqs_unit ON mcqs (unit);
      CREATE INDEX IF NOT EXISTS idx_mcqs_chapter_status ON mcqs (chapter, status);
      CREATE INDEX IF NOT EXISTS idx_mcqs_unit_topic ON mcqs (unit_topic);
      CREATE INDEX IF NOT EXISTS idx_mcqs_tags_gin ON mcqs USING GIN (tags);
      CREATE INDEX IF NOT EXISTS idx_learner_answers_learner ON learner_answers (learner_id, answered_at DESC);
      CREATE INDEX IF NOT EXISTS idx_learner_answers_mcq ON learner_answers (mcq_id);
      CREATE INDEX IF NOT EXISTS idx_test_sessions_learner ON test_sessions (learner_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_test_sessions_published ON test_sessions (published_test_id, learner_id);
    `);

    // Seed default built-in QuizSpark AI persona
    const personaCheck = await client.query(`SELECT id FROM ai_personas WHERE is_system = TRUE LIMIT 1`);
    if (personaCheck.rows.length === 0) {
      await client.query(
        `INSERT INTO ai_personas (admin_id, name, description, system_prompt, default_model, is_system)
         VALUES (NULL, 'QuizSpark AI', 'Default concise assistant for study notes, MCQs, and general questions.',
                 'You are QuizSpark AI, a sharp and helpful assistant. Respond naturally and directly in clean Markdown (headings, lists, bold, code blocks when helpful) without unnecessary boilerplate introductions.',
                 '', TRUE)`
      );
    }

    // Seed default AI models (only Gemini 4 Hydrogen and Gemini 3.8 Flash by default)
    const aiModelCount = await client.query('SELECT COUNT(*)::int AS count FROM ai_models');
    if (aiModelCount.rows[0].count === 0) {
      await client.query(
        `INSERT INTO ai_models (model_id, display_name, is_default)
         VALUES ('gemini-4-hydrogen', 'Gemini 4 Hydrogen', TRUE),
                ('gemini-3.8-flash', 'Gemini 3.8 Flash', FALSE)
         ON CONFLICT (model_id) DO NOTHING`
      );
    }
    if (process.env.GEMINI_MODELS) {
      const extraModels = process.env.GEMINI_MODELS.split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const modelId of extraModels) {
        await client.query(
          `INSERT INTO ai_models (model_id, display_name, is_default)
           VALUES ($1, $1, FALSE)
           ON CONFLICT (model_id) DO NOTHING`,
          [modelId.slice(0, 120)]
        );
      }
    }

    // Seed default Tags into taxonomy
    for (const defaultTag of ['Past Paper', 'General', 'Book Question']) {
      await client.query(
        `INSERT INTO taxonomy (kind, name) VALUES ('tag', $1) ON CONFLICT DO NOTHING`,
        [defaultTag]
      );
    }

    // Seed default Super Admin if none exists
    const adminCheck = await client.query('SELECT COUNT(*)::int AS count FROM admins');
    let seedAdminId = null;
    if (adminCheck.rows[0].count === 0) {
      const defaultEmail = (process.env.DEFAULT_ADMIN_EMAIL || 'admin@mcqbank.com').trim().toLowerCase();
      const defaultPassword = process.env.DEFAULT_ADMIN_PASSWORD || 'ChangeMe123!';
      const hash = await bcrypt.hash(defaultPassword, 10);
      const inserted = await client.query(
        `INSERT INTO admins (name, email, password_hash, can_upload, can_manage_bank, can_create_tests, can_view_test_results, can_view_data, can_create_admin, is_super_admin)
         VALUES ($1, $2, $3, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE, TRUE)
         RETURNING id`,
        ['Super Admin', defaultEmail, hash]
      );
      seedAdminId = inserted.rows[0].id;
      console.log(`[DB] Seeded default Super Admin: ${defaultEmail}`);
    }

    // Seed sample MCQs ONLY on first-ever initialization (never re-seed after admin deletes them)
    const seedFlag = await client.query(`SELECT value FROM app_settings WHERE key = 'initial_seed_done'`);
    const mcqCheck = await client.query('SELECT COUNT(*)::int AS count FROM mcqs');
    if (seedFlag.rows.length === 0 && mcqCheck.rows[0].count === 0) {
      for (const m of SEED_MCQS) {
        await client.query(
          `INSERT INTO mcqs
            (book, unit, chapter, unit_topic, question_text, option_a, option_b, option_c, option_d, correct_option, explanation, tags, status, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'published', $13)`,
          [
            m.book,
            m.unit,
            m.chapter,
            m.unit_topic,
            m.question_text,
            m.option_a,
            m.option_b,
            m.option_c,
            m.option_d,
            m.correct_option,
            m.explanation,
            m.tags,
            seedAdminId,
          ]
        );
      }
      await client.query(
        `INSERT INTO app_settings (key, value) VALUES ('initial_seed_done', 'true') ON CONFLICT (key) DO NOTHING`
      );
      console.log(`[DB] Seeded ${SEED_MCQS.length} sample MCQs across 3 books/chapters.`);
    } else {
      await client.query(
        `INSERT INTO app_settings (key, value) VALUES ('initial_seed_done', 'true') ON CONFLICT (key) DO NOTHING`
      );
      // Backfill existing seed rows if they still have 'General Book'
      await client.query(`
        UPDATE mcqs SET book = 'World Studies Vol. 1', unit = 'Unit 1: Physical Earth'
        WHERE book = 'General Book' AND chapter = 'Chapter 1: World Geography';
        UPDATE mcqs SET book = 'Core Sciences Vol. 1', unit = 'Unit 2: Mechanics & Energy'
        WHERE book = 'General Book' AND chapter = 'Chapter 2: Classical Physics';
        UPDATE mcqs SET book = 'Computing Handbook', unit = 'Unit 1: Foundations'
        WHERE book = 'General Book' AND chapter = 'Chapter 3: Computer Science Fundamentals';
      `);
    }
  } finally {
    client.release();
  }
}

module.exports = { pool, initDb };
