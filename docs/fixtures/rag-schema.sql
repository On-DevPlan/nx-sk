-- RAG 服务完整表结构（任务 #138）
-- 覆盖：文档 → 版本 → 切片 → 向量 / 集合（知识库）/ 入库任务 / 检索链路 / 会话 / 密钥。
-- 每张表都带 status（枚举写在注释里）与必要的 type 字段，便于按状态驱动流程。
-- 最后一节 status_types 是**枚举字典**：status / type 的取值不硬编码在代码里，
-- 新状态只要插一行就能被前端筛选、后台流程、AI 读懂——这就是「适配各种 status type」的落点。

CREATE TABLE status_types (
  id bigserial PRIMARY KEY,
  scope varchar(64) NOT NULL,
  code varchar(32) NOT NULL,
  label varchar(64) NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_terminal boolean NOT NULL DEFAULT false,
  description text,
  status varchar(16) NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_status_types UNIQUE (scope, code)
);
COMMENT ON TABLE status_types IS '枚举字典：所有 status / type / kind 列的取值都登记在这里，新增状态插一行即可';
COMMENT ON COLUMN status_types.scope IS '作用域：表名.列名（如 documents.status / ingestion_jobs.kind）';
COMMENT ON COLUMN status_types.code IS '存进业务列的原始值（active / pending / failed …）';
COMMENT ON COLUMN status_types.label IS '界面展示名';
COMMENT ON COLUMN status_types.is_terminal IS '终态（流程不再推进，如 succeeded / failed / deleted）';
COMMENT ON COLUMN status_types.status IS 'active / deprecated';

CREATE TABLE users (
  id bigserial PRIMARY KEY,
  email varchar(255) NOT NULL UNIQUE,
  display_name varchar(64),
  status varchar(16) NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE users IS '账号：RAG 服务的调用方与后台使用者';
COMMENT ON COLUMN users.status IS 'active / disabled';

CREATE TABLE embedding_models (
  id bigserial PRIMARY KEY,
  provider varchar(32) NOT NULL,
  name varchar(64) NOT NULL,
  dimension integer NOT NULL,
  distance varchar(16) NOT NULL DEFAULT 'cosine',
  max_tokens integer,
  status varchar(16) NOT NULL DEFAULT 'active',
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_embedding_models UNIQUE (provider, name)
);
COMMENT ON TABLE embedding_models IS '向量模型登记：维度与距离函数决定向量列怎么建、怎么查';
COMMENT ON COLUMN embedding_models.provider IS 'openai / anthropic / local / custom';
COMMENT ON COLUMN embedding_models.distance IS 'cosine / l2 / ip（决定 pgvector 的索引算子类）';
COMMENT ON COLUMN embedding_models.status IS 'active / deprecated / disabled';

CREATE TABLE collections (
  id bigserial PRIMARY KEY,
  name varchar(128) NOT NULL UNIQUE,
  description text,
  owner_id bigint,
  embedding_model_id bigint NOT NULL,
  chunk_size integer NOT NULL DEFAULT 512,
  chunk_overlap integer NOT NULL DEFAULT 64,
  slice_method varchar(32) NOT NULL DEFAULT 'token',
  visibility varchar(16) NOT NULL DEFAULT 'private',
  status varchar(16) NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz,
  CONSTRAINT fk_collections_owner FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_collections_model FOREIGN KEY (embedding_model_id) REFERENCES embedding_models (id) ON DELETE RESTRICT
);
COMMENT ON TABLE collections IS '知识库（检索命名空间）：一个库绑定一个向量模型与一套切片参数';
COMMENT ON COLUMN collections.slice_method IS 'fixed / token / semantic / heading / recursive';
COMMENT ON COLUMN collections.visibility IS 'private / team / public';
COMMENT ON COLUMN collections.status IS 'active / paused / archived';

CREATE TABLE documents (
  id bigserial PRIMARY KEY,
  external_id varchar(128),
  title varchar(512) NOT NULL,
  source_type varchar(32) NOT NULL,
  source_uri text,
  mime_type varchar(128),
  language varchar(16),
  size_bytes bigint,
  checksum varchar(64) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'pending',
  error_message text,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz,
  CONSTRAINT uq_documents_checksum UNIQUE (checksum)
);
COMMENT ON TABLE documents IS '文档：一份来源文件 / 网页 / 接口数据，按内容哈希去重';
COMMENT ON COLUMN documents.source_type IS 'file / url / api / confluence / notion / manual';
COMMENT ON COLUMN documents.status IS 'pending / parsing / chunking / embedding / ready / failed / deleted';
COMMENT ON COLUMN documents.checksum IS '内容哈希（sha256）；同一份内容重复入库时命中这一列';

CREATE TABLE document_versions (
  id bigserial PRIMARY KEY,
  document_id bigint NOT NULL,
  version integer NOT NULL DEFAULT 1,
  checksum varchar(64) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_document_versions_doc FOREIGN KEY (document_id) REFERENCES documents (id) ON DELETE CASCADE,
  CONSTRAINT uq_document_versions UNIQUE (document_id, version)
);
COMMENT ON TABLE document_versions IS '文档版本：重新入库生成新版本，旧版本的切片保留可追溯';
COMMENT ON COLUMN document_versions.status IS 'active / superseded / deleted';

CREATE TABLE chunks (
  id bigserial PRIMARY KEY,
  document_id bigint NOT NULL,
  version_id bigint NOT NULL,
  chunk_index integer NOT NULL,
  content text NOT NULL,
  token_count integer,
  char_start integer,
  char_end integer,
  slice_method varchar(32) NOT NULL,
  slice_params jsonb,
  embedding_status varchar(16) NOT NULL DEFAULT 'pending',
  embedding_model_id bigint,
  embedding vector(1536),
  embedded_at timestamptz,
  status varchar(16) NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_chunks_doc FOREIGN KEY (document_id) REFERENCES documents (id) ON DELETE CASCADE,
  CONSTRAINT fk_chunks_version FOREIGN KEY (version_id) REFERENCES document_versions (id) ON DELETE CASCADE,
  CONSTRAINT fk_chunks_model FOREIGN KEY (embedding_model_id) REFERENCES embedding_models (id) ON DELETE SET NULL,
  CONSTRAINT uq_chunks_position UNIQUE (version_id, chunk_index)
);
COMMENT ON TABLE chunks IS '切片：一行一个 chunk，自带正文与向量（pgvector 下向量直接挂在切片上）';
COMMENT ON COLUMN chunks.slice_method IS 'fixed / token / semantic / heading / recursive';
COMMENT ON COLUMN chunks.embedding_status IS 'pending / running / done / failed / skipped';
COMMENT ON COLUMN chunks.status IS 'active / hidden / deleted';
COMMENT ON COLUMN chunks.embedding IS 'pgvector 列；维度必须与 embedding_model_id 指向的模型一致';

CREATE TABLE collection_documents (
  id bigserial PRIMARY KEY,
  collection_id bigint NOT NULL,
  document_id bigint NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'active',
  added_by bigint,
  added_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_cd_collection FOREIGN KEY (collection_id) REFERENCES collections (id) ON DELETE CASCADE,
  CONSTRAINT fk_cd_document FOREIGN KEY (document_id) REFERENCES documents (id) ON DELETE CASCADE,
  CONSTRAINT fk_cd_user FOREIGN KEY (added_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT uq_cd UNIQUE (collection_id, document_id)
);
COMMENT ON TABLE collection_documents IS '知识库 ↔ 文档：一份文档可以进多个库，各库独立算状态';
COMMENT ON COLUMN collection_documents.status IS 'active / pending / failed / removed';

CREATE TABLE ingestion_jobs (
  id bigserial PRIMARY KEY,
  collection_id bigint,
  document_id bigint,
  kind varchar(16) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'queued',
  progress integer NOT NULL DEFAULT 0,
  attempts integer NOT NULL DEFAULT 0,
  error_message text,
  payload jsonb,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_jobs_collection FOREIGN KEY (collection_id) REFERENCES collections (id) ON DELETE SET NULL,
  CONSTRAINT fk_jobs_document FOREIGN KEY (document_id) REFERENCES documents (id) ON DELETE CASCADE
);
COMMENT ON TABLE ingestion_jobs IS '入库任务：解析 / 切片 / 向量化 / 重建索引都走这张表排队';
COMMENT ON COLUMN ingestion_jobs.kind IS 'ingest / reindex / embed / delete';
COMMENT ON COLUMN ingestion_jobs.status IS 'queued / running / succeeded / failed / canceled';

CREATE TABLE job_events (
  id bigserial PRIMARY KEY,
  job_id bigint NOT NULL,
  level varchar(8) NOT NULL DEFAULT 'info',
  stage varchar(32),
  message text NOT NULL,
  logged_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_job_events_job FOREIGN KEY (job_id) REFERENCES ingestion_jobs (id) ON DELETE CASCADE
);
COMMENT ON TABLE job_events IS '任务日志：每个阶段一行，排查入库失败时按 job_id 拉全链路';
COMMENT ON COLUMN job_events.level IS 'debug / info / warn / error';

CREATE TABLE conversations (
  id bigserial PRIMARY KEY,
  user_id bigint,
  title varchar(256),
  collection_id bigint,
  status varchar(16) NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz,
  CONSTRAINT fk_conversations_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_conversations_collection FOREIGN KEY (collection_id) REFERENCES collections (id) ON DELETE SET NULL
);
COMMENT ON TABLE conversations IS '会话：一次问答的上下文容器，默认绑定一个知识库';
COMMENT ON COLUMN conversations.status IS 'active / archived / deleted';

CREATE TABLE messages (
  id bigserial PRIMARY KEY,
  conversation_id bigint NOT NULL,
  role varchar(16) NOT NULL,
  content text,
  status varchar(16) NOT NULL DEFAULT 'done',
  token_count integer,
  model varchar(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_messages_conversation FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE
);
COMMENT ON TABLE messages IS '消息：user / assistant / system / tool 四类角色共用一张表';
COMMENT ON COLUMN messages.role IS 'user / assistant / system / tool';
COMMENT ON COLUMN messages.status IS 'streaming / done / failed / canceled';

CREATE TABLE retrievals (
  id bigserial PRIMARY KEY,
  message_id bigint,
  collection_id bigint,
  query text NOT NULL,
  strategy varchar(16) NOT NULL DEFAULT 'vector',
  top_k integer NOT NULL DEFAULT 8,
  status varchar(16) NOT NULL DEFAULT 'ok',
  latency_ms integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_retrievals_message FOREIGN KEY (message_id) REFERENCES messages (id) ON DELETE SET NULL,
  CONSTRAINT fk_retrievals_collection FOREIGN KEY (collection_id) REFERENCES collections (id) ON DELETE SET NULL
);
COMMENT ON TABLE retrievals IS '检索记录：每次问答的召回请求，用于评估与调参';
COMMENT ON COLUMN retrievals.strategy IS 'vector / keyword / hybrid';
COMMENT ON COLUMN retrievals.status IS 'ok / empty / timeout / error';

CREATE TABLE retrieval_hits (
  id bigserial PRIMARY KEY,
  retrieval_id bigint NOT NULL,
  chunk_id bigint NOT NULL,
  rank integer NOT NULL,
  score numeric(6,5) NOT NULL,
  used_in_answer boolean NOT NULL DEFAULT false,
  CONSTRAINT fk_hits_retrieval FOREIGN KEY (retrieval_id) REFERENCES retrievals (id) ON DELETE CASCADE,
  CONSTRAINT fk_hits_chunk FOREIGN KEY (chunk_id) REFERENCES chunks (id) ON DELETE CASCADE,
  CONSTRAINT uq_hits UNIQUE (retrieval_id, chunk_id)
);
COMMENT ON TABLE retrieval_hits IS '召回明细：一次检索命中的切片与分数，used_in_answer 记录是否真被引用';
COMMENT ON COLUMN retrieval_hits.score IS '相似度 / 融合分（0–1）；不同 strategy 的分数量纲不同，跨策略比较要看 rank';

CREATE TABLE api_keys (
  id bigserial PRIMARY KEY,
  user_id bigint,
  name varchar(64) NOT NULL,
  key_hash varchar(128) NOT NULL UNIQUE,
  scopes varchar(256) NOT NULL DEFAULT 'read',
  status varchar(16) NOT NULL DEFAULT 'active',
  last_used_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_api_keys_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);
COMMENT ON TABLE api_keys IS '调用密钥：只存哈希；scopes 决定能读哪些库、能不能写';
COMMENT ON COLUMN api_keys.scopes IS '逗号分隔：read / write / admin';
COMMENT ON COLUMN api_keys.status IS 'active / revoked / expired';

-- 枚举字典的种子数据：每个 status / type / kind 列的取值。
INSERT INTO status_types (scope, code, label, sort_order, is_terminal) VALUES
  ('users.status', 'active', '正常', 0, false),
  ('users.status', 'disabled', '停用', 1, true),
  ('documents.status', 'pending', '待处理', 0, false),
  ('documents.status', 'parsing', '解析中', 1, false),
  ('documents.status', 'chunking', '切片中', 2, false),
  ('documents.status', 'embedding', '向量化中', 3, false),
  ('documents.status', 'ready', '可检索', 4, true),
  ('documents.status', 'failed', '失败', 5, true),
  ('documents.status', 'deleted', '已删除', 6, true),
  ('documents.source_type', 'file', '文件', 0, false),
  ('documents.source_type', 'url', '网页', 1, false),
  ('documents.source_type', 'api', '接口', 2, false),
  ('documents.source_type', 'confluence', 'Confluence', 3, false),
  ('documents.source_type', 'notion', 'Notion', 4, false),
  ('documents.source_type', 'manual', '手工录入', 5, false),
  ('chunks.embedding_status', 'pending', '待向量化', 0, false),
  ('chunks.embedding_status', 'running', '向量化中', 1, false),
  ('chunks.embedding_status', 'done', '已完成', 2, true),
  ('chunks.embedding_status', 'failed', '失败', 3, true),
  ('chunks.embedding_status', 'skipped', '跳过', 4, true),
  ('chunks.slice_method', 'fixed', '定长', 0, false),
  ('chunks.slice_method', 'token', '按 token', 1, false),
  ('chunks.slice_method', 'semantic', '语义', 2, false),
  ('chunks.slice_method', 'heading', '按标题', 3, false),
  ('chunks.slice_method', 'recursive', '递归', 4, false),
  ('ingestion_jobs.kind', 'ingest', '入库', 0, false),
  ('ingestion_jobs.kind', 'reindex', '重建索引', 1, false),
  ('ingestion_jobs.kind', 'embed', '补向量', 2, false),
  ('ingestion_jobs.kind', 'delete', '删除', 3, false),
  ('ingestion_jobs.status', 'queued', '排队中', 0, false),
  ('ingestion_jobs.status', 'running', '执行中', 1, false),
  ('ingestion_jobs.status', 'succeeded', '成功', 2, true),
  ('ingestion_jobs.status', 'failed', '失败', 3, true),
  ('ingestion_jobs.status', 'canceled', '已取消', 4, true),
  ('retrievals.strategy', 'vector', '向量', 0, false),
  ('retrievals.strategy', 'keyword', '关键词', 1, false),
  ('retrievals.strategy', 'hybrid', '混合', 2, false),
  ('retrievals.status', 'ok', '有结果', 0, true),
  ('retrievals.status', 'empty', '无结果', 1, true),
  ('retrievals.status', 'timeout', '超时', 2, true),
  ('retrievals.status', 'error', '出错', 3, true),
  ('messages.role', 'user', '用户', 0, false),
  ('messages.role', 'assistant', '助手', 1, false),
  ('messages.role', 'system', '系统', 2, false),
  ('messages.role', 'tool', '工具', 3, false),
  ('messages.status', 'streaming', '流式输出中', 0, false),
  ('messages.status', 'done', '完成', 1, true),
  ('messages.status', 'failed', '失败', 2, true),
  ('messages.status', 'canceled', '已取消', 3, true),
  ('api_keys.status', 'active', '有效', 0, false),
  ('api_keys.status', 'revoked', '已吊销', 1, true),
  ('api_keys.status', 'expired', '已过期', 2, true);
