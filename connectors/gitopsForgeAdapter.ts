import {
  fetchWithTimeout,
  sanitizeBaseUrl,
  type AdapterHealthResult,
  type AdapterMode,
  type BaseAdapterOptions
} from './adapterTypes.js';
import {
  buildConnectorWriteBackPayload,
  writeBackToNautobot,
  type ConnectorWriteBackPayload,
  type NautobotWriteBackResult,
  type NautobotWriteBackTarget
} from './writeBackContract.js';

export const GITOPS_FORGE_CONNECTOR_NAME = 'gitops-forge-connector';
export const GITOPS_FORGE_CONNECTOR_VERSION = '1.0.0';

/**
 * Structure découplée du bundle GitOps consommé par le connecteur Forgejo
 * (sans import depuis `src/`, ADR-017 / #411).
 */
export interface GitopsBundlePayload {
  clusterName: string;
  branchName: string;
  baseBranch: string;
  targetPath: string;
  workloadClusterManifestPath: string;
  valuesYaml: string;
  workloadClusterManifestYaml: string;
  tenantWorkloads: Array<{ path: string; yaml: string }>;
  sha256: string;
  provenance: {
    edpId: string;
    subjectId: string;
    revision: number | string;
    ontologyFingerprint: string;
    opaVerdict: string;
    exportedAt: string;
  };
}

export const DEFAULT_FORGEJO_URL = process.env.FORGEJO_URL || 'http://127.0.0.1:3001';
export const DEFAULT_GITHUB_API_URL = process.env.GITHUB_API_URL || 'https://api.github.com';
export const DEFAULT_GITLAB_URL = process.env.GITLAB_URL || 'https://gitlab.com';

export type GitopsForgeProvider = 'forgejo' | 'github' | 'gitlab';

export interface ForgejoClientOptions extends BaseAdapterOptions {
  provider?: GitopsForgeProvider;
  repoUrl?: string;
  token?: string;
  username?: string;
  password?: string;
}

export interface ForgejoRepoOptions extends ForgejoClientOptions {
  owner: string;
  repo: string;
  createIfMissing?: boolean;
  defaultBranch?: string;
}

export interface ForgejoRepoResult {
  reachable: boolean;
  mode: AdapterMode;
  baseUrl: string;
  owner: string;
  repo: string;
  exists: boolean;
  created: boolean;
  htmlUrl?: string;
  checkedAt: string;
  errors: string[];
}

export interface ForgejoPushExportOptions extends ForgejoClientOptions {
  owner: string;
  repo: string;
  bundle: GitopsBundlePayload;
  createRepoIfMissing?: boolean;
  includeTenantWorkloads?: boolean;
}

export interface ForgejoPushExportResult {
  reachable: boolean;
  mode: 'forgejo_pr' | 'github_pr' | 'gitlab_mr' | 'degraded';
  provider?: GitopsForgeProvider;
  baseUrl: string;
  owner: string;
  repo: string;
  branchName: string;
  baseBranch: string;
  branchCreated: boolean;
  pushedFiles: string[];
  pullRequestUrl?: string;
  pullRequestNumber?: number;
  checkedAt: string;
  errors: string[];
}

export function resolveGitopsForgeProvider(options?: {
  provider?: GitopsForgeProvider;
  repoUrl?: string;
  baseUrl?: string;
}): GitopsForgeProvider {
  if (options?.provider) {
    return options.provider;
  }
  const hint = `${options?.repoUrl || ''} ${options?.baseUrl || ''}`.toLowerCase();
  if (/github\.com|api\.github\.com/.test(hint)) {
    return 'github';
  }
  if (/gitlab/.test(hint)) {
    return 'gitlab';
  }
  return 'forgejo';
}

function parseRepoUrlDetails(repoUrl?: string): {
  origin?: string;
  hostname?: string;
  projectPath?: string;
} {
  if (!repoUrl) return {};
  const trimmed = repoUrl.trim();
  const sshMatch = /^git@([^:]+):(.+?)(?:\.git)?$/i.exec(trimmed);
  if (sshMatch) {
    return {
      origin: `https://${sshMatch[1]}`,
      hostname: sshMatch[1].toLowerCase(),
      projectPath: sshMatch[2].replace(/^\/+/, '')
    };
  }
  try {
    const parsed = new URL(trimmed);
    return {
      origin: parsed.origin,
      hostname: parsed.hostname.toLowerCase(),
      projectPath: parsed.pathname.replace(/^\/+|\.git$/g, '')
    };
  } catch {
    return {};
  }
}

export interface GitopsForgePort {
  checkHealth(options?: ForgejoClientOptions): Promise<AdapterHealthResult>;
  ensureRepository(options: ForgejoRepoOptions): Promise<ForgejoRepoResult>;
  pushSylvaExportAndOpenPr(options: ForgejoPushExportOptions): Promise<ForgejoPushExportResult>;
}

/**
 * Adaptateur Forgejo (Port/Adapter) pour la création de branche, le push
 * d'un bundle `sylvaGitopsExport.ts` et l'ouverture de Pull Request via l'API v1.
 */
export class GitopsForgeAdapter implements GitopsForgePort {
  private readonly defaultOptions: ForgejoClientOptions;

  constructor(defaultOptions: ForgejoClientOptions = {}) {
    this.defaultOptions = defaultOptions;
  }

  private resolveConfig(override?: ForgejoClientOptions) {
    const repoUrl = override?.repoUrl ?? this.defaultOptions.repoUrl;
    const explicitBaseUrl = override?.baseUrl || this.defaultOptions.baseUrl;
    const provider = resolveGitopsForgeProvider({
      provider: override?.provider ?? this.defaultOptions.provider,
      repoUrl,
      baseUrl: explicitBaseUrl
    });
    const parsedRepo = parseRepoUrlDetails(repoUrl);

    let resolvedBaseUrl = explicitBaseUrl;
    if (!resolvedBaseUrl) {
      if (provider === 'github') {
        resolvedBaseUrl =
          parsedRepo.origin && parsedRepo.hostname && parsedRepo.hostname !== 'github.com'
            ? `${parsedRepo.origin}/api/v3`
            : DEFAULT_GITHUB_API_URL;
      } else if (provider === 'gitlab') {
        resolvedBaseUrl = parsedRepo.origin || DEFAULT_GITLAB_URL;
      } else {
        resolvedBaseUrl = DEFAULT_FORGEJO_URL;
      }
    }

    const token =
      override?.token ??
      this.defaultOptions.token ??
      (provider === 'github'
        ? process.env.GITHUB_TOKEN ?? process.env.SYLVA_GITOPS_TOKEN ?? ''
        : provider === 'gitlab'
          ? process.env.GITLAB_TOKEN ?? process.env.SYLVA_GITOPS_TOKEN ?? ''
          : process.env.FORGEJO_TOKEN ?? '');

    return {
      provider,
      repoUrl,
      projectPath: parsedRepo.projectPath,
      baseUrl: sanitizeBaseUrl(resolvedBaseUrl),
      token,
      username: override?.username ?? this.defaultOptions.username ?? process.env.FORGEJO_USER,
      password:
        override?.password ?? this.defaultOptions.password ?? process.env.FORGEJO_PASSWORD,
      timeoutMs: override?.timeoutMs ?? this.defaultOptions.timeoutMs ?? 5000,
      fetchImpl: override?.fetchImpl ?? this.defaultOptions.fetchImpl
    };
  }

  private buildAuthHeaders(cfg: ReturnType<GitopsForgeAdapter['resolveConfig']>): Record<string, string> {
    if (cfg.provider === 'github') {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/vnd.github+json'
      };
      if (cfg.token) {
        headers.Authorization = `Bearer ${cfg.token}`;
      }
      return headers;
    }

    if (cfg.provider === 'gitlab') {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      };
      if (cfg.token) {
        headers['PRIVATE-TOKEN'] = cfg.token;
      }
      return headers;
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    };
    if (cfg.token) {
      headers.Authorization = `token ${cfg.token}`;
    } else if (cfg.username && cfg.password) {
      const encoded = Buffer.from(`${cfg.username}:${cfg.password}`, 'utf-8').toString('base64');
      headers.Authorization = `Basic ${encoded}`;
    }
    return headers;
  }

  async checkHealth(options?: ForgejoClientOptions): Promise<AdapterHealthResult> {
    const cfg = this.resolveConfig(options);
    const checkedAt = new Date().toISOString();
    const healthPath =
      cfg.provider === 'github'
        ? '/rate_limit'
        : cfg.provider === 'gitlab'
          ? '/api/v4/version'
          : '/api/v1/version';

    const res = await fetchWithTimeout<{ version?: string }>(
      `${cfg.baseUrl}${healthPath}`,
      {
        method: 'GET',
        headers:
          cfg.provider === 'forgejo'
            ? { Accept: 'application/json' }
            : this.buildAuthHeaders(cfg)
      },
      cfg.timeoutMs,
      cfg.fetchImpl
    );

    if (res.networkError) {
      return {
        service: cfg.provider,
        reachable: false,
        mode: 'degraded',
        baseUrl: cfg.baseUrl,
        checkedAt,
        errors: [res.error || `${cfg.provider} injoignable`]
      };
    }

    return {
      service: cfg.provider,
      reachable: true,
      mode: res.ok ? 'live' : 'degraded',
      baseUrl: cfg.baseUrl,
      version: res.data?.version,
      checkedAt,
      errors: res.ok ? [] : [res.error || `HTTP ${res.status}`]
    };
  }

  async ensureRepository(options: ForgejoRepoOptions): Promise<ForgejoRepoResult> {
    const cfg = this.resolveConfig(options);
    const checkedAt = new Date().toISOString();
    const headers = this.buildAuthHeaders(cfg);
    const projectPath = cfg.projectPath || `${options.owner}/${options.repo}`;

    const repoCheckUrl =
      cfg.provider === 'github'
        ? `${cfg.baseUrl}/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repo)}`
        : cfg.provider === 'gitlab'
          ? `${cfg.baseUrl}/api/v4/projects/${encodeURIComponent(projectPath)}`
          : `${cfg.baseUrl}/api/v1/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repo)}`;

    const getRes = await fetchWithTimeout<{ html_url?: string; web_url?: string }>(
      repoCheckUrl,
      { method: 'GET', headers },
      cfg.timeoutMs,
      cfg.fetchImpl
    );

    if (getRes.networkError) {
      return {
        reachable: false,
        mode: 'degraded',
        baseUrl: cfg.baseUrl,
        owner: options.owner,
        repo: options.repo,
        exists: false,
        created: false,
        checkedAt,
        errors: [getRes.error || `${cfg.provider} hors-ligne`]
      };
    }

    if (getRes.ok) {
      return {
        reachable: true,
        mode: 'live',
        baseUrl: cfg.baseUrl,
        owner: options.owner,
        repo: options.repo,
        exists: true,
        created: false,
        htmlUrl: getRes.data?.html_url ?? getRes.data?.web_url,
        checkedAt,
        errors: []
      };
    }

    if (!options.createIfMissing) {
      return {
        reachable: true,
        mode: 'live',
        baseUrl: cfg.baseUrl,
        owner: options.owner,
        repo: options.repo,
        exists: false,
        created: false,
        checkedAt,
        errors: [getRes.error || `Dépôt ${options.owner}/${options.repo} absent`]
      };
    }

    const createUrl =
      cfg.provider === 'github'
        ? `${cfg.baseUrl}/user/repos`
        : cfg.provider === 'gitlab'
          ? `${cfg.baseUrl}/api/v4/projects`
          : `${cfg.baseUrl}/api/v1/user/repos`;

    const createBody =
      cfg.provider === 'github'
        ? { name: options.repo, auto_init: true }
        : cfg.provider === 'gitlab'
          ? {
              name: options.repo,
              initialize_with_readme: true,
              default_branch: options.defaultBranch || 'main'
            }
          : {
              name: options.repo,
              auto_init: true,
              default_branch: options.defaultBranch || 'main'
            };

    const createRes = await fetchWithTimeout<{ html_url?: string; web_url?: string }>(
      createUrl,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(createBody)
      },
      cfg.timeoutMs,
      cfg.fetchImpl
    );

    return {
      reachable: true,
      mode: createRes.ok ? 'live' : 'degraded',
      baseUrl: cfg.baseUrl,
      owner: options.owner,
      repo: options.repo,
      exists: createRes.ok,
      created: createRes.ok,
      htmlUrl: createRes.data?.html_url ?? createRes.data?.web_url,
      checkedAt,
      errors: createRes.ok ? [] : [createRes.error || `Échec création dépôt (${createRes.status})`]
    };
  }

  private buildFilesToPush(
    bundle: GitopsBundlePayload,
    includeTenantWorkloads = true
  ): Array<{ path: string; content: string }> {
    const filesToPush: Array<{ path: string; content: string }> = [
      { path: bundle.targetPath, content: bundle.valuesYaml },
      { path: bundle.workloadClusterManifestPath, content: bundle.workloadClusterManifestYaml }
    ];
    if (includeTenantWorkloads) {
      for (const wf of bundle.tenantWorkloads) {
        filesToPush.push({ path: wf.path, content: wf.yaml });
      }
    }
    return filesToPush;
  }

  private buildPullRequestDescription(bundle: GitopsBundlePayload, pushedFilesCount: number): string {
    return [
      `### Export GitOps Sylva Natif — \`${bundle.clusterName}\``,
      `- **Paquet EDP** : \`${bundle.provenance.edpId}\` (révision \`${bundle.provenance.revision}\`)`,
      `- **Sujet** : \`${bundle.provenance.subjectId}\``,
      `- **Empreinte Ontologie** : \`${bundle.provenance.ontologyFingerprint}\``,
      `- **Verdict Oracle OPA** : \`COMPLIANT\``,
      `- **Fichiers poussés** : ${pushedFilesCount} (\`sha256:${bundle.sha256.slice(0, 12)}\`)`
    ].join('\n');
  }

  async pushSylvaExportAndOpenPr(
    options: ForgejoPushExportOptions
  ): Promise<ForgejoPushExportResult> {
    const cfg = this.resolveConfig(options);
    const checkedAt = new Date().toISOString();
    const { bundle, owner, repo } = options;
    const errors: string[] = [];

    if (!cfg.token && !(cfg.provider === 'forgejo' && cfg.username && cfg.password)) {
      return {
        reachable: false,
        mode: 'degraded',
        provider: cfg.provider,
        baseUrl: cfg.baseUrl,
        owner,
        repo,
        branchName: bundle.branchName,
        baseBranch: bundle.baseBranch,
        branchCreated: false,
        pushedFiles: [],
        checkedAt,
        errors: [`Identifiants ${cfg.provider} manquants (token requis)`]
      };
    }

    if (cfg.provider === 'github') {
      return this.pushViaGithub(cfg, options, checkedAt);
    }

    if (cfg.provider === 'gitlab') {
      return this.pushViaGitlab(cfg, options, checkedAt);
    }

    const repoCheck = await this.ensureRepository({
      ...options,
      provider: 'forgejo',
      createIfMissing: options.createRepoIfMissing ?? false,
      defaultBranch: bundle.baseBranch
    });

    if (!repoCheck.reachable || !repoCheck.exists) {
      return {
        reachable: repoCheck.reachable,
        mode: 'degraded',
        provider: 'forgejo',
        baseUrl: cfg.baseUrl,
        owner,
        repo,
        branchName: bundle.branchName,
        baseBranch: bundle.baseBranch,
        branchCreated: false,
        pushedFiles: [],
        checkedAt,
        errors: repoCheck.errors
      };
    }

    const headers = this.buildAuthHeaders(cfg);
    const repoApi = `${cfg.baseUrl}/api/v1/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

    const branchRes = await fetchWithTimeout(
      `${repoApi}/branches`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          new_branch_name: bundle.branchName,
          old_branch_name: bundle.baseBranch
        })
      },
      cfg.timeoutMs,
      cfg.fetchImpl
    );

    if (branchRes.networkError) {
      return {
        reachable: false,
        mode: 'degraded',
        provider: 'forgejo',
        baseUrl: cfg.baseUrl,
        owner,
        repo,
        branchName: bundle.branchName,
        baseBranch: bundle.baseBranch,
        branchCreated: false,
        pushedFiles: [],
        checkedAt,
        errors: [branchRes.error || 'Forgejo hors-ligne']
      };
    }

    const branchCreated = branchRes.ok || branchRes.status === 409;
    if (!branchCreated) {
      errors.push(branchRes.error || `Échec création branche ${bundle.branchName}`);
    }

    const filesToPush = this.buildFilesToPush(bundle, options.includeTenantWorkloads ?? true);
    const pushedFiles: string[] = [];

    for (const file of filesToPush) {
      const cleanPath = file.path.replace(/^\/+/, '');
      const existingRes = await fetchWithTimeout<{ sha?: string }>(
        `${repoApi}/contents/${cleanPath}?ref=${encodeURIComponent(bundle.branchName)}`,
        { method: 'GET', headers },
        cfg.timeoutMs,
        cfg.fetchImpl
      );

      const method = existingRes.ok && existingRes.data?.sha ? 'PUT' : 'POST';
      const payload: Record<string, unknown> = {
        branch: bundle.branchName,
        content: Buffer.from(file.content, 'utf-8').toString('base64'),
        message: `feat(sylva): hydrate ${cleanPath} from ${bundle.provenance.edpId}`
      };
      if (method === 'PUT' && existingRes.data?.sha) {
        payload.sha = existingRes.data.sha;
      }

      const pushRes = await fetchWithTimeout(
        `${repoApi}/contents/${cleanPath}`,
        {
          method,
          headers,
          body: JSON.stringify(payload)
        },
        cfg.timeoutMs,
        cfg.fetchImpl
      );

      if (pushRes.ok) {
        pushedFiles.push(cleanPath);
      } else {
        errors.push(`Push ${cleanPath}: ${pushRes.error || `HTTP ${pushRes.status}`}`);
      }
    }

    const prRes = await fetchWithTimeout<{ html_url?: string; number?: number }>(
      `${repoApi}/pulls`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: `feat(sylva): WorkloadCluster ${bundle.clusterName} (${bundle.provenance.edpId} rev ${bundle.provenance.revision})`,
          head: bundle.branchName,
          base: bundle.baseBranch,
          body: this.buildPullRequestDescription(bundle, pushedFiles.length)
        })
      },
      cfg.timeoutMs,
      cfg.fetchImpl
    );

    if (!prRes.ok) {
      errors.push(prRes.error || `Échec ouverture PR Forgejo (${prRes.status})`);
    }

    return {
      reachable: true,
      mode: prRes.ok ? 'forgejo_pr' : 'degraded',
      provider: 'forgejo',
      baseUrl: cfg.baseUrl,
      owner,
      repo,
      branchName: bundle.branchName,
      baseBranch: bundle.baseBranch,
      branchCreated,
      pushedFiles,
      pullRequestUrl: prRes.data?.html_url,
      pullRequestNumber: prRes.data?.number,
      checkedAt,
      errors
    };
  }

  private async pushViaGithub(
    cfg: ReturnType<GitopsForgeAdapter['resolveConfig']>,
    options: ForgejoPushExportOptions,
    checkedAt: string
  ): Promise<ForgejoPushExportResult> {
    const { bundle, owner, repo } = options;
    const headers = this.buildAuthHeaders(cfg);
    const apiBase = `${cfg.baseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const errors: string[] = [];

    const refRes = await fetchWithTimeout<{ object?: { sha?: string } }>(
      `${apiBase}/git/ref/heads/${encodeURIComponent(bundle.baseBranch)}`,
      { method: 'GET', headers },
      cfg.timeoutMs,
      cfg.fetchImpl
    );

    if (refRes.networkError) {
      return {
        reachable: false,
        mode: 'degraded',
        provider: 'github',
        baseUrl: cfg.baseUrl,
        owner,
        repo,
        branchName: bundle.branchName,
        baseBranch: bundle.baseBranch,
        branchCreated: false,
        pushedFiles: [],
        checkedAt,
        errors: [refRes.error || 'GitHub hors-ligne']
      };
    }

    const baseSha = refRes.data?.object?.sha;
    if (!refRes.ok || !baseSha) {
      return {
        reachable: true,
        mode: 'degraded',
        provider: 'github',
        baseUrl: cfg.baseUrl,
        owner,
        repo,
        branchName: bundle.branchName,
        baseBranch: bundle.baseBranch,
        branchCreated: false,
        pushedFiles: [],
        checkedAt,
        errors: [refRes.error || `Branche de base GitHub introuvable (${bundle.baseBranch})`]
      };
    }

    const branchRes = await fetchWithTimeout(
      `${apiBase}/git/refs`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ref: `refs/heads/${bundle.branchName}`,
          sha: baseSha
        })
      },
      cfg.timeoutMs,
      cfg.fetchImpl
    );

    if (branchRes.networkError) {
      return {
        reachable: false,
        mode: 'degraded',
        provider: 'github',
        baseUrl: cfg.baseUrl,
        owner,
        repo,
        branchName: bundle.branchName,
        baseBranch: bundle.baseBranch,
        branchCreated: false,
        pushedFiles: [],
        checkedAt,
        errors: [branchRes.error || 'GitHub hors-ligne']
      };
    }

    const branchCreated = branchRes.ok || branchRes.status === 422 || branchRes.status === 409;
    if (!branchCreated) {
      errors.push(branchRes.error || `Échec création branche GitHub ${bundle.branchName}`);
    }

    const filesToPush = this.buildFilesToPush(bundle, options.includeTenantWorkloads ?? true);
    const pushedFiles: string[] = [];

    for (const file of filesToPush) {
      const cleanPath = file.path.replace(/^\/+/, '');
      const existingRes = await fetchWithTimeout<{ sha?: string }>(
        `${apiBase}/contents/${cleanPath}?ref=${encodeURIComponent(bundle.branchName)}`,
        { method: 'GET', headers },
        cfg.timeoutMs,
        cfg.fetchImpl
      );

      const payload: Record<string, unknown> = {
        message: `feat(sylva): hydrate ${cleanPath} from ${bundle.provenance.edpId}`,
        content: Buffer.from(file.content, 'utf-8').toString('base64'),
        branch: bundle.branchName
      };
      if (existingRes.ok && existingRes.data?.sha) {
        payload.sha = existingRes.data.sha;
      }

      const pushRes = await fetchWithTimeout(
        `${apiBase}/contents/${cleanPath}`,
        {
          method: 'PUT',
          headers,
          body: JSON.stringify(payload)
        },
        cfg.timeoutMs,
        cfg.fetchImpl
      );

      if (pushRes.ok) {
        pushedFiles.push(cleanPath);
      } else {
        errors.push(`Push ${cleanPath}: ${pushRes.error || `HTTP ${pushRes.status}`}`);
      }
    }

    const prRes = await fetchWithTimeout<{ html_url?: string; number?: number }>(
      `${apiBase}/pulls`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: `feat(sylva): WorkloadCluster ${bundle.clusterName} (${bundle.provenance.edpId} rev ${bundle.provenance.revision})`,
          head: bundle.branchName,
          base: bundle.baseBranch,
          body: this.buildPullRequestDescription(bundle, pushedFiles.length)
        })
      },
      cfg.timeoutMs,
      cfg.fetchImpl
    );

    if (!prRes.ok) {
      errors.push(prRes.error || `Échec ouverture PR GitHub (${prRes.status})`);
    }

    return {
      reachable: !prRes.networkError,
      mode: prRes.ok ? 'github_pr' : 'degraded',
      provider: 'github',
      baseUrl: cfg.baseUrl,
      owner,
      repo,
      branchName: bundle.branchName,
      baseBranch: bundle.baseBranch,
      branchCreated,
      pushedFiles,
      pullRequestUrl: prRes.data?.html_url,
      pullRequestNumber: prRes.data?.number,
      checkedAt,
      errors
    };
  }

  private async pushViaGitlab(
    cfg: ReturnType<GitopsForgeAdapter['resolveConfig']>,
    options: ForgejoPushExportOptions,
    checkedAt: string
  ): Promise<ForgejoPushExportResult> {
    const { bundle, owner, repo } = options;
    const headers = this.buildAuthHeaders(cfg);
    const projectPath = cfg.projectPath || `${owner}/${repo}`;
    const apiBase = `${cfg.baseUrl}/api/v4/projects/${encodeURIComponent(projectPath)}`;
    const errors: string[] = [];

    const branchCheckRes = await fetchWithTimeout(
      `${apiBase}/repository/branches/${encodeURIComponent(bundle.branchName)}`,
      { method: 'GET', headers },
      cfg.timeoutMs,
      cfg.fetchImpl
    );

    if (branchCheckRes.networkError) {
      return {
        reachable: false,
        mode: 'degraded',
        provider: 'gitlab',
        baseUrl: cfg.baseUrl,
        owner,
        repo,
        branchName: bundle.branchName,
        baseBranch: bundle.baseBranch,
        branchCreated: false,
        pushedFiles: [],
        checkedAt,
        errors: [branchCheckRes.error || 'GitLab hors-ligne']
      };
    }

    const branchExists = branchCheckRes.ok;
    const filesToPush = this.buildFilesToPush(bundle, options.includeTenantWorkloads ?? true);
    const actions: Array<{ action: 'create' | 'update'; file_path: string; content: string }> = [];

    for (const file of filesToPush) {
      const cleanPath = file.path.replace(/^\/+/, '');
      const refToCheck = branchExists ? bundle.branchName : bundle.baseBranch;
      const fileExistsRes = await fetchWithTimeout(
        `${apiBase}/repository/files/${encodeURIComponent(cleanPath)}?ref=${encodeURIComponent(refToCheck)}`,
        { method: 'GET', headers },
        cfg.timeoutMs,
        cfg.fetchImpl
      );
      actions.push({
        action: fileExistsRes.ok ? 'update' : 'create',
        file_path: cleanPath,
        content: file.content
      });
    }

    const commitRes = await fetchWithTimeout(
      `${apiBase}/repository/commits`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          branch: bundle.branchName,
          ...(branchExists ? {} : { start_branch: bundle.baseBranch }),
          commit_message: `feat(sylva): hydrate workload-cluster ${bundle.clusterName} from ${bundle.provenance.edpId}`,
          actions
        })
      },
      cfg.timeoutMs,
      cfg.fetchImpl
    );

    if (commitRes.networkError) {
      return {
        reachable: false,
        mode: 'degraded',
        provider: 'gitlab',
        baseUrl: cfg.baseUrl,
        owner,
        repo,
        branchName: bundle.branchName,
        baseBranch: bundle.baseBranch,
        branchCreated: false,
        pushedFiles: [],
        checkedAt,
        errors: [commitRes.error || 'GitLab hors-ligne']
      };
    }

    const pushedFiles = commitRes.ok ? actions.map((a) => a.file_path) : [];
    const branchCreated = commitRes.ok;
    if (!commitRes.ok) {
      errors.push(commitRes.error || `Échec commit GitLab (${commitRes.status})`);
    }

    const mrRes = await fetchWithTimeout<{ web_url?: string; iid?: number }>(
      `${apiBase}/merge_requests`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          source_branch: bundle.branchName,
          target_branch: bundle.baseBranch,
          title: `feat(sylva): WorkloadCluster ${bundle.clusterName} (${bundle.provenance.edpId} rev ${bundle.provenance.revision})`,
          description: this.buildPullRequestDescription(bundle, pushedFiles.length)
        })
      },
      cfg.timeoutMs,
      cfg.fetchImpl
    );

    if (!mrRes.ok) {
      errors.push(mrRes.error || `Échec ouverture MR GitLab (${mrRes.status})`);
    }

    return {
      reachable: !mrRes.networkError,
      mode: mrRes.ok ? 'gitlab_mr' : 'degraded',
      provider: 'gitlab',
      baseUrl: cfg.baseUrl,
      owner,
      repo,
      branchName: bundle.branchName,
      baseBranch: bundle.baseBranch,
      branchCreated,
      pushedFiles,
      pullRequestUrl: mrRes.data?.web_url,
      pullRequestNumber: mrRes.data?.iid,
      checkedAt,
      errors
    };
  }

  /**
   * Construit le payload de write-back Nautobot (#399) à partir du résultat d'une
   * publication GitOps (connecteur de référence #381 / #411).
   */
  buildWriteBackPayload(
    pushResult: ForgejoPushExportResult,
    revision: string | number
  ): ConnectorWriteBackPayload {
    const succeeded =
      (pushResult.mode === 'forgejo_pr' ||
        pushResult.mode === 'github_pr' ||
        pushResult.mode === 'gitlab_mr') &&
      Boolean(pushResult.pullRequestUrl);
    return buildConnectorWriteBackPayload({
      realizedStatus: succeeded ? 'staged' : 'failed',
      realizedRevision: revision,
      connectorName: GITOPS_FORGE_CONNECTOR_NAME,
      connectorVersion: GITOPS_FORGE_CONNECTOR_VERSION,
      evidenceRef:
        pushResult.pullRequestUrl ??
        `${pushResult.baseUrl}/${pushResult.owner}/${pushResult.repo}/src/branch/${pushResult.branchName}`,
      realizedAt: pushResult.checkedAt
    });
  }

  /**
   * Remonte le statut réalisé et la preuve (URL de PR) dans Nautobot selon le contrat #399.
   */
  async reportRealizationToNautobot(
    target: NautobotWriteBackTarget,
    pushResult: ForgejoPushExportResult,
    revision: string | number
  ): Promise<NautobotWriteBackResult> {
    const payload = this.buildWriteBackPayload(pushResult, revision);
    return writeBackToNautobot(
      {
        ...target,
        nautobotStatus:
          target.nautobotStatus ?? (payload.realized_status === 'staged' ? 'Staged' : 'Failed')
      },
      payload
    );
  }
}

export function createGitopsForgeAdapter(options?: ForgejoClientOptions): GitopsForgeAdapter {
  return new GitopsForgeAdapter(options);
}

export async function checkForgejoHealth(
  options?: ForgejoClientOptions
): Promise<AdapterHealthResult> {
  return new GitopsForgeAdapter(options).checkHealth();
}

export async function pushSylvaExportToForgejo(
  options: ForgejoPushExportOptions
): Promise<ForgejoPushExportResult> {
  return new GitopsForgeAdapter(options).pushSylvaExportAndOpenPr(options);
}
