import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma } from '../../src/lib/server/prisma.js';
import {
  loadOntologyCatalog,
  resetRuntimeOntologyOverlay,
  type OntologyCatalog
} from '../../src/lib/server/edp/ontologyClient.js';
import {
  composeMultiAxisHydration,
  evaluateMultiAxisOracle,
  findLeavesWithOracleRulesWithoutProjections
} from '../../src/lib/server/edp/refinementCoverage.js';
import {
  syncHydratedInventoryToNautobot,
  pullLiveInventoryFromNautobot,
  scopedNautobotName
} from '../../src/lib/server/edp/nautobotSync.js';
import { evaluateOobVrfDrift } from '../../src/lib/server/edp/oobVrfReconciliation.js';
import { reconcileProject } from '../../src/lib/server/edp/reconciliationJob.js';

const U = 'urn:archinex:ontology:';

function createStatefulOobNautobot(options: { supportsVrfStatus?: boolean } = {}) {
  const store = new Map<string, Array<Record<string, any>>>();
  let seq = 0;
  let statusCT = options.supportsVrfStatus
    ? ['dcim.device', 'dcim.interface', 'ipam.vrf', 'ipam.prefix', 'ipam.ipaddress']
    : ['dcim.device', 'dcim.interface', 'ipam.prefix', 'ipam.ipaddress'];
  let locationTypeCT: string[] = [];
  const calls: Array<{ method: string; path: string; body?: any }> = [];

  const ok = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = (init?.method || 'GET').toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path: url.pathname + url.search, body });

    if (url.pathname === '/api/status/') {
      return ok({ 'nautobot-version': options.supportsVrfStatus ? '3.2.6' : '2.3.0' });
    }
    if (url.pathname === '/api/extras/statuses/') {
      return ok({
        results: [
          { id: 'st-planned', name: 'Planned', content_types: statusCT },
          { id: 'st-active', name: 'Active', content_types: statusCT }
        ]
      });
    }
    if (url.pathname === '/api/extras/statuses/st-planned/' && method === 'PATCH') {
      statusCT = body.content_types;
      return ok({ id: 'st-planned', content_types: statusCT });
    }
    if (url.pathname === '/api/dcim/locations/') {
      return ok({ results: [{ id: 'loc-1', name: 'dc-main', location_type: { id: 'lt-1' } }] });
    }
    if (url.pathname === '/api/dcim/location-types/lt-1/') {
      if (method === 'PATCH') {
        locationTypeCT = body.content_types;
        return ok({ id: 'lt-1', content_types: locationTypeCT });
      }
      return ok({ id: 'lt-1', content_types: locationTypeCT });
    }
    if (url.pathname === '/api/ipam/namespaces/' && method === 'GET' && !url.searchParams.has('name')) {
      return ok({ results: [{ id: 'ns-global', name: 'Global' }] });
    }

    if (method === 'GET') {
      const detail = url.pathname.match(/^(.*\/)([^/]+)\/$/);
      const detailRow = detail
        ? (store.get(detail[1]) || []).find((r) => r.id === detail[2])
        : undefined;
      if (detailRow) return ok(detailRow);

      const rows = store.get(url.pathname) || [];
      const alias: Record<string, string> = { device_id: 'device' };
      const filtered = rows.filter((r) =>
        [...url.searchParams.entries()].every(([k0, v]) => {
          if (k0 === 'limit' || k0 === 'tags') return true;
          const k = alias[k0] || k0;
          return !(k in r) || String(r[k]) === v;
        })
      );
      if (url.pathname === '/api/extras/tags/' && url.searchParams.has('name')) {
        return ok({ results: filtered });
      }
      if (url.pathname === '/api/dcim/devices/') {
        const statuses = [
          { id: 'st-planned', name: 'Planned' },
          { id: 'st-active', name: 'Active' }
        ];
        const hydratedDevices = filtered.map((r) => {
          const st = statuses.find((x) => x.id === r.status);
          const { device_type: _dt, ...rest } = r;
          return {
            ...rest,
            status: st ? { id: st.id, value: st.name.toLowerCase(), name: st.name } : r.status
          };
        });
        return ok({ count: hydratedDevices.length, results: hydratedDevices });
      }
      return ok({ count: filtered.length, results: filtered });
    }

    if (method === 'POST') {
      const obj = { id: `uuid-${++seq}`, ...body };
      store.set(url.pathname, [...(store.get(url.pathname) || []), obj]);
      return ok(obj, 201);
    }

    if (method === 'PATCH') {
      const idMatch = url.pathname.match(/^(.*\/)([^/]+)\/$/);
      if (idMatch) {
        const rows = store.get(idMatch[1]) || [];
        const row = rows.find((r) => r.id === idMatch[2]);
        if (row) Object.assign(row, body);
        return ok(row || {});
      }
    }

    return ok({});
  };

  return {
    calls,
    store,
    fetchImpl,
    list: (path: string) => store.get(path) || []
  };
}

describe('Issue #417 — Garde insufficient_input, preuve VRF OOB & règle OAM hors bastion', () => {
  const createdProjectIds: string[] = [];

  beforeEach(() => {
    resetRuntimeOntologyOverlay();
  });

  afterAll(async () => {
    for (const pid of createdProjectIds) {
      await prisma.reconciliationRun.deleteMany({ where: { projectId: pid } });
      await prisma.projectReconciliationState.deleteMany({ where: { projectId: pid } });
      await prisma.driftFinding.deleteMany({ where: { projectId: pid } });
      const subs = await prisma.subject.findMany({ where: { projectId: pid }, select: { id: true } });
      for (const s of subs) {
        await prisma.executableDecisionPackage.deleteMany({ where: { subjectId: s.id } });
      }
      await prisma.subject.deleteMany({ where: { projectId: pid } });
      await prisma.project.deleteMany({ where: { id: pid } });
    }
  });

  describe('1. Garde anti-vacuité insufficient_input pour feuille sans projections', () => {
    it('retourne insufficient_input (jamais compliant) si une feuille déclare oracle_rules sans projections', async () => {
      const base = await loadOntologyCatalog({ includeRuntimeOverlay: true });
      const oobUrn = `${U}telecom:network:oob`;
      const brokenCatalog: OntologyCatalog = structuredClone(base);
      delete brokenCatalog.entities[oobUrn].projections;

      const bindings = [{ urn: oobUrn, revision: brokenCatalog.entities[oobUrn].revision }];
      const gaps = findLeavesWithOracleRulesWithoutProjections(bindings, brokenCatalog);
      expect(gaps).toHaveLength(1);
      expect(gaps[0].reason).toBe('missing_projections');
      expect(gaps[0].rules.length).toBeGreaterThan(0);

      const inv = composeMultiAxisHydration('sub-417-no-proj', bindings, brokenCatalog);
      const evalRes = await evaluateMultiAxisOracle(inv, bindings, brokenCatalog);
      expect(evalRes.verdict).toBe('insufficient_input');
      expect(evalRes.insufficientInputReasons?.join(' ')).toContain(oobUrn);
    });

    it('retourne insufficient_input si projections est vide {} ou manque un paramètre de rule_cards', async () => {
      const base = await loadOntologyCatalog({ includeRuntimeOverlay: true });
      const oobUrn = `${U}telecom:network:oob`;

      // Cas projections: {}
      const emptyProjCatalog: OntologyCatalog = structuredClone(base);
      emptyProjCatalog.entities[oobUrn].projections = {};
      const bindings = [{ urn: oobUrn, revision: emptyProjCatalog.entities[oobUrn].revision }];
      const emptyEval = await evaluateMultiAxisOracle(
        composeMultiAxisHydration('sub-417-empty-proj', bindings, emptyProjCatalog),
        bindings,
        emptyProjCatalog
      );
      expect(emptyEval.verdict).toBe('insufficient_input');

      // Cas paramètre exigé par rule_cards manquant dans projections
      const missingParamCatalog: OntologyCatalog = structuredClone(base);
      missingParamCatalog.entities[oobUrn].projections = { required_status: 'planned' };
      const gaps = findLeavesWithOracleRulesWithoutProjections(bindings, missingParamCatalog);
      expect(gaps).toHaveLength(1);
      expect(gaps[0].reason).toBe('missing_rule_parameters');
      expect(gaps[0].missingParameters).toContain('requires_dedicated_vrf');

      const missingParamEval = await evaluateMultiAxisOracle(
        composeMultiAxisHydration('sub-417-missing-param', bindings, missingParamCatalog),
        bindings,
        missingParamCatalog
      );
      expect(missingParamEval.verdict).toBe('insufficient_input');
      expect(missingParamEval.insufficientInputReasons?.join(' ')).toContain('requires_dedicated_vrf');
    });

    it('ignore les feuilles émergentes mais signale une URN inconnue du catalogue', async () => {
      const base = await loadOntologyCatalog({ includeRuntimeOverlay: true });
      const gaps = findLeavesWithOracleRulesWithoutProjections(
        [
          { urn: 'urn:archinex:ontology:application:emergent:new_telemetry_collector', revision: 1 },
          { urn: 'urn:archinex:ontology:unknown:retired:leaf', revision: 1 }
        ],
        base
      );
      expect(gaps).toHaveLength(1);
      expect(gaps[0].urn).toBe('urn:archinex:ontology:unknown:retired:leaf');
      expect(gaps[0].reason).toBe('missing_entity');
    });
  });

  describe('2. VRF OOB planifiée dans nautobotSync & preuve en dérive Nautobot / OPA / Réconciliation', () => {
    it('crée la VRF OOB en statut planifié (3.x) ou sans statut (2.x), lie Interface.vrf + VRFPrefixAssignment et reste idempotent', async () => {
      const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
      const bindings = [
        `${U}infrastructure:server:baremetal`,
        `${U}telecom:network:oob`,
        `${U}security:zone:oam`
      ].map((urn) => ({ urn, revision: catalog.entities[urn].revision }));

      const hydrated = composeMultiAxisHydration('sub-417-sync', bindings, catalog);

      // Nautobot 2.x : pas de champ status sur ipam.vrf
      const nb2 = createStatefulOobNautobot({ supportsVrfStatus: false });
      const sum2 = await syncHydratedInventoryToNautobot(hydrated, {
        baseUrl: 'http://localhost:8080',
        token: 'tok',
        projectScope: 'proj-oob',
        fetchImpl: nb2.fetchImpl
      });
      expect(sum2.errors).toEqual([]);
      const oobVrf2 = nb2.list('/api/ipam/vrfs/').find((v) => v.name === 'proj-oob--OOB-MGMT-VRF');
      expect(oobVrf2).toBeDefined();
      expect(oobVrf2?.status).toBeUndefined();

      const ifaces2 = nb2.list('/api/dcim/interfaces/');
      const mgmtIface = ifaces2.find((i) => i.name === 'oob0');
      const dataIface = ifaces2.find((i) => i.name === 'eth0');
      expect(mgmtIface?.vrf).toBe(oobVrf2?.id);
      expect(dataIface?.vrf).not.toBe(oobVrf2?.id);

      const vrfPrefixAssignments = nb2.list('/api/ipam/vrf-prefix-assignments/');
      expect(vrfPrefixAssignments.some((a) => a.vrf === oobVrf2?.id)).toBe(true);

      // 2e push : idempotence stricte (zéro POST/PATCH)
      const callsBefore = nb2.calls.length;
      const sum2Repeat = await syncHydratedInventoryToNautobot(hydrated, {
        baseUrl: 'http://localhost:8080',
        token: 'tok',
        projectScope: 'proj-oob',
        fetchImpl: nb2.fetchImpl
      });
      expect(sum2Repeat.errors).toEqual([]);
      expect(nb2.calls.slice(callsBefore).filter((c) => c.method !== 'GET')).toEqual([]);

      // Nautobot 3.x : Planned autorise ipam.vrf -> status envoyé sur la VRF OOB
      const nb3 = createStatefulOobNautobot({ supportsVrfStatus: true });
      const sum3 = await syncHydratedInventoryToNautobot(hydrated, {
        baseUrl: 'http://localhost:8080',
        token: 'tok',
        projectScope: 'proj-oob3',
        fetchImpl: nb3.fetchImpl
      });
      expect(sum3.errors).toEqual([]);
      const oobVrf3 = nb3.list('/api/ipam/vrfs/').find((v) => v.name === 'proj-oob3--OOB-MGMT-VRF');
      expect(oobVrf3?.status).toBe('st-planned');
    });

    it('prouve la dérive OOB VRF au pull Nautobot (VRF absente, oob0 hors VRF, eth0 dans VRF OOB, préfixe détaché) et déclenche OPA', async () => {
      const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
      const bindings = [
        `${U}infrastructure:server:baremetal`,
        `${U}telecom:network:oob`,
        `${U}security:zone:oam`,
        `${U}platform:env:iso_prod_3tiers`,
        `${U}facilities:power:dual_feed_2n`
      ].map((urn) => ({ urn, revision: catalog.entities[urn].revision }));

      const baseline = composeMultiAxisHydration('sub-417-pull', bindings, catalog);
      const nb = createStatefulOobNautobot({ supportsVrfStatus: true });
      await syncHydratedInventoryToNautobot(baseline, {
        baseUrl: 'http://localhost:8080',
        token: 'tok',
        projectScope: 'proj-pull',
        fetchImpl: nb.fetchImpl
      });

      // Pull nominal : zéro dérive OOB
      const pullClean = await pullLiveInventoryFromNautobot(baseline, {
        baseUrl: 'http://localhost:8080',
        token: 'tok',
        projectScope: 'proj-pull',
        fetchImpl: nb.fetchImpl
      });
      expect(pullClean.findings.filter((f) => f.attributeKey.startsWith('oob_'))).toEqual([]);
      const opaClean = await evaluateMultiAxisOracle(pullClean.inventory, bindings, catalog);
      expect(opaClean.violations).toEqual([]);
      expect(opaClean.verdict).toBe('compliant');

      // Cas A : un opérateur bascule oob0 hors VRF OOB ET met eth0 dans la VRF OOB + dérive préfixe
      const oobVrf = nb.list('/api/ipam/vrfs/').find((v) => v.name === 'proj-pull--OOB-MGMT-VRF')!;
      const mgmtIface = nb.list('/api/dcim/interfaces/').find((i) => i.name === 'oob0')!;
      const dataIface = nb.list('/api/dcim/interfaces/').find((i) => i.name === 'eth0')!;
      mgmtIface.vrf = null;
      dataIface.vrf = oobVrf.id;

      const mgmtPrefix = nb.list('/api/ipam/prefixes/').find((p) => p.prefix === '192.0.2.0/24')!;
      const dataPrefix = nb.list('/api/ipam/prefixes/').find((p) => p.prefix === '10.20.0.0/24')!;
      const assign = nb.list('/api/ipam/vrf-prefix-assignments/');
      for (const a of assign) {
        if (a.prefix === mgmtPrefix.id) a.vrf = 'other-vrf';
        if (a.prefix === dataPrefix.id) a.vrf = oobVrf.id;
      }

      const pullDrifted = await pullLiveInventoryFromNautobot(baseline, {
        baseUrl: 'http://localhost:8080',
        token: 'tok',
        projectScope: 'proj-pull',
        fetchImpl: nb.fetchImpl
      });
      expect(pullDrifted.findings.some((f) => f.attributeKey === 'oob_interface_vrf')).toBe(true);
      expect(
        pullDrifted.findings.some(
          (f) => f.attributeKey === 'oob_vrf_shared_with_data' && f.severity === 'critical'
        )
      ).toBe(true);
      expect(
        pullDrifted.findings.filter((f) => f.attributeKey === 'oob_prefix_vrf_binding').length
      ).toBe(2);

      const opaDrifted = await evaluateMultiAxisOracle(pullDrifted.inventory, bindings, catalog);
      expect(opaDrifted.verdict).toBe('violated');
      expect(opaDrifted.violations.map((v) => v.rule)).toContain(
        'data.archinex.edp.multiaxis.deny_shared_oob_network'
      );

      // Cas B : suppression pure et simple de la VRF OOB dans Nautobot
      const pureMissing = evaluateOobVrfDrift({
        baselineHydrated: structuredClone(baseline),
        scope: 'proj-pull',
        liveVrfs: [],
        liveInterfaces: [],
        driftBase: {
          projectId: 'proj-pull',
          subjectId: 'sub-417-pull',
          decisionId: null,
          clauseRefs: [],
          outOfDecision: false,
          sourceEvent: 'test'
        },
        mutateBaseline: true
      });
      expect(pureMissing.missingOobVrfs).toEqual(['OOB-MGMT-VRF']);
      expect(pureMissing.findings.some((f) => f.attributeKey === 'oob_vrf_missing')).toBe(true);
    });

    it('isole strictement la preuve en dérive VRF OOB entre deux projets partageant un même Nautobot', async () => {
      const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
      const bindings = [
        `${U}infrastructure:server:baremetal`,
        `${U}telecom:network:oob`,
        `${U}security:zone:oam`
      ].map((urn) => ({ urn, revision: catalog.entities[urn].revision }));

      const baselineA = composeMultiAxisHydration('sub-iso-a', bindings, catalog);
      const baselineB = composeMultiAxisHydration('sub-iso-b', bindings, catalog);
      const nb = createStatefulOobNautobot({ supportsVrfStatus: true });

      await syncHydratedInventoryToNautobot(baselineA, {
        baseUrl: 'http://localhost:8080',
        token: 'tok',
        projectScope: 'proj-a',
        fetchImpl: nb.fetchImpl
      });
      await syncHydratedInventoryToNautobot(baselineB, {
        baseUrl: 'http://localhost:8080',
        token: 'tok',
        projectScope: 'proj-b',
        fetchImpl: nb.fetchImpl
      });

      const devA = nb.list('/api/dcim/devices/').find((d) => String(d.name).startsWith('proj-a--'))!;
      const ifaceOobA = nb
        .list('/api/dcim/interfaces/')
        .find((i) => i.device === devA.id && i.name === 'oob0')!;
      ifaceOobA.vrf = null;

      const pullA = await pullLiveInventoryFromNautobot(baselineA, {
        baseUrl: 'http://localhost:8080',
        token: 'tok',
        projectScope: 'proj-a',
        fetchImpl: nb.fetchImpl
      });
      expect(pullA.findings.some((f) => f.attributeKey === 'oob_interface_vrf')).toBe(true);

      const pullB = await pullLiveInventoryFromNautobot(baselineB, {
        baseUrl: 'http://localhost:8080',
        token: 'tok',
        projectScope: 'proj-b',
        fetchImpl: nb.fetchImpl
      });
      expect(pullB.findings.filter((f) => f.attributeKey.startsWith('oob_'))).toEqual([]);
    });

    it('intègre la preuve en dérive VRF OOB dans reconcileProject et résout après remédiation', async () => {
      const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
      const bindings = [
        `${U}infrastructure:server:baremetal`,
        `${U}telecom:network:oob`,
        `${U}security:zone:oam`
      ].map((urn) => ({ urn, revision: catalog.entities[urn].revision }));

      const runId = `rec417_${Date.now()}`;
      const projectId = `proj_${runId}`;
      const subjectId = `sub_${runId}`;
      const decisionId = `dec_${runId}`;
      const scope = `rec417`;
      createdProjectIds.push(projectId);

      const hydrated = composeMultiAxisHydration(subjectId, bindings, catalog);
      const nb = createStatefulOobNautobot({ supportsVrfStatus: true });
      await syncHydratedInventoryToNautobot(hydrated, {
        baseUrl: 'https://nautobot.sim.local',
        token: 'tok',
        projectScope: scope,
        trace: { projectId, subjectId, decisionId, decisionRevision: 1 },
        fetchImpl: nb.fetchImpl
      });

      // Déplacer oob0 hors VRF OOB pour provoquer une dérive détectable par reconcileProject
      const oobVrf = nb.list('/api/ipam/vrfs/').find((v) => v.name === scopedNautobotName('OOB-MGMT-VRF', scope, 100))!;
      const oobIface = nb.list('/api/dcim/interfaces/').find((i) => i.name === 'oob0')!;
      const savedVrfId = oobIface.vrf;
      expect(savedVrfId).toBe(oobVrf.id);
      oobIface.vrf = null;

      await prisma.project.create({
        data: {
          id: projectId,
          title: 'Projet Test OOB VRF 417',
          shortName: 'REC417',
          type: 'generic_blueprint',
          badge: 'TEST',
          description: 'Test réconciliation VRF OOB #417',
          strategy: JSON.stringify({
            nautobot: {
              url: 'https://nautobot.sim.local',
              token: 'tok',
              isolationPrefix: scope,
              isolateByProject: true
            }
          })
        }
      });

      await prisma.subject.create({
        data: {
          id: subjectId,
          projectId,
          sectionRef: 'SEC-417',
          name: 'Plan OOB dédié',
          deliberationStatus: 'decided'
        }
      });

      await prisma.executableDecisionPackage.create({
        data: {
          id: `edp_${runId}`,
          decisionId,
          subjectId,
          revision: 1,
          status: 'validated',
          content: JSON.stringify({
            metadata: { id: `edp_${runId}`, status: 'validated', revision: 1 },
            decision_context: { clause_refs: ['urn:archinex:kb:clause:3gpp:ts33_501_oam_segregation'] },
            hydratedInventory: hydrated
          }),
          policyHash: 'hash-417',
          validatedAt: new Date('2026-11-28T10:00:00.000Z')
        }
      });

      const firstRun = await reconcileProject(projectId, {
        trigger: 'manual',
        fetchImpl: nb.fetchImpl
      });
      expect(firstRun.status).toBe('succeeded');
      expect(firstRun.openFindingsCount).toBeGreaterThanOrEqual(1);

      const openFindings = await prisma.driftFinding.findMany({
        where: { projectId, state: 'open' }
      });
      expect(openFindings.some((f) => f.attributeKey === 'oob_interface_vrf')).toBe(true);

      // Remédier dans Nautobot et relancer : l'écart doit passer à remediated
      oobIface.vrf = savedVrfId;
      const secondRun = await reconcileProject(projectId, {
        trigger: 'manual',
        fetchImpl: nb.fetchImpl
      });
      expect(secondRun.status).toBe('succeeded');
      expect(secondRun.resolvedFindingsCount).toBeGreaterThanOrEqual(1);

      const remainingOob = await prisma.driftFinding.findMany({
        where: { projectId, state: 'open', attributeKey: 'oob_interface_vrf' }
      });
      expect(remainingOob).toEqual([]);
    });
  });

  describe('3. Règle OAM sans accès direct hors bastion (deny_direct_oam_access_outside_bastion)', () => {
    it('hydrate access_paths nominal via bastion dynamique et rejette tout accès direct hors bastion', async () => {
      const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
      const baseUrns = [
        `${U}infrastructure:server:baremetal`,
        `${U}telecom:network:oob`,
        `${U}security:zone:oam`,
        `${U}platform:env:iso_prod_3tiers`,
        `${U}facilities:power:dual_feed_2n`,
        `${U}security:bastion:wallix_pam`,
        `${U}observability:soc:siem_syslog_tls_nis2`,
        `${U}network:proxy:squid_explicit_fqdn`
      ];
      const bindings = baseUrns.map((urn) => ({ urn, revision: catalog.entities[urn].revision }));

      // Nominal : access_paths pointe vers admin-bastion avec via_bastion=true, direct=false
      const cleanInv = composeMultiAxisHydration('sub-417-oam-ok', bindings, catalog);
      expect(cleanInv.access_paths?.length).toBeGreaterThanOrEqual(1);
      expect(cleanInv.access_paths?.[0]).toMatchObject({
        via_bastion: true,
        direct: false,
        bastion_ref: 'admin-bastion'
      });

      const cleanEval = await evaluateMultiAxisOracle(cleanInv, bindings, catalog);
      expect(cleanEval.verdict).toBe('compliant');

      // Dérive 1 : bastion_required=true sur la zone OAM mais chemin direct injecté (oamDirectAccessOutsideBastion)
      const directInv = composeMultiAxisHydration('sub-417-oam-direct', bindings, catalog, {
        oamDirectAccessOutsideBastion: true
      });
      const directEval = await evaluateMultiAxisOracle(directInv, bindings, catalog);
      expect(directEval.verdict).toBe('violated');
      const v = directEval.violations.find((x) =>
        x.rule.endsWith('deny_direct_oam_access_outside_bastion')
      );
      expect(v).toBeDefined();
      expect(v?.violated_clause_urn).toBe('urn:archinex:kb:clause:nis2:oam_strict_bastion');

      // Dérive 2 : accessPaths avec via_bastion=true mais bastion_ref vide
      const missingRefInv = composeMultiAxisHydration('sub-417-oam-empty-ref', bindings, catalog, {
        accessPaths: [
          {
            id: 'path-no-ref',
            source: 'admin-workstation',
            target_zone: String(cleanInv.security_zones[0].zone_id),
            target_zone_urn: `${U}security:zone:oam`,
            via_bastion: true,
            direct: false,
            bastion_ref: ''
          }
        ]
      });
      const missingRefEval = await evaluateMultiAxisOracle(missingRefInv, bindings, catalog);
      expect(missingRefEval.verdict).toBe('violated');
      expect(
        missingRefEval.violations.some((x) =>
          x.rule.endsWith('deny_direct_oam_access_outside_bastion')
        )
      ).toBe(true);

      // Dérive 2b : accessPaths avec bastion_ref null ou non-string -> violé (non contournable)
      const nullRefInv = composeMultiAxisHydration('sub-417-oam-null-ref', bindings, catalog, {
        accessPaths: [
          {
            id: 'path-null-ref',
            source: 'admin-workstation',
            target_zone: String(cleanInv.security_zones[0].zone_id),
            target_zone_urn: `${U}security:zone:oam`,
            via_bastion: true,
            direct: false,
            bastion_ref: null as unknown as string
          }
        ]
      });
      const nullRefEval = await evaluateMultiAxisOracle(nullRefInv, bindings, catalog);
      expect(nullRefEval.verdict).toBe('violated');
      expect(
        nullRefEval.violations.some((x) =>
          x.rule.endsWith('deny_direct_oam_access_outside_bastion')
        )
      ).toBe(true);

      // Garde anti-vacuité : accessPaths vide alors que bastion_required=true -> insufficient_input
      const emptyPathsInv = composeMultiAxisHydration('sub-417-oam-empty', bindings, catalog, {
        accessPaths: []
      });
      const emptyPathsEval = await evaluateMultiAxisOracle(emptyPathsInv, bindings, catalog);
      expect(emptyPathsEval.verdict).toBe('insufficient_input');
      expect(emptyPathsEval.insufficientInputReasons?.join(' ')).toContain('access_paths');
    });

    it('détecte la suppression totale des vrf-prefix-assignments (Nautobot 3.x count:0) et isole les interfaces étrangères si liveDevices est vide', async () => {
      const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
      const bindings = [
        `${U}infrastructure:server:baremetal`,
        `${U}telecom:network:oob`,
        `${U}security:zone:oam`
      ].map((urn) => ({ urn, revision: catalog.entities[urn].revision }));

      const baseline = composeMultiAxisHydration('sub-417-edge', bindings, catalog);

      // Cas 1 : Nautobot 3.x DRF renvoie { count: 0, results: [] } après suppression de tous les bindings préfixe↔VRF
      const nb = createStatefulOobNautobot({ supportsVrfStatus: true });
      await syncHydratedInventoryToNautobot(baseline, {
        baseUrl: 'http://localhost:8080',
        token: 'tok',
        projectScope: 'alpha',
        fetchImpl: nb.fetchImpl
      });
      // Vider la table vrf-prefix-assignments tout en conservant le format DRF { count: 0, results: [] }
      nb.list('/api/ipam/vrf-prefix-assignments/').length = 0;
      const pullAfterDelete = await pullLiveInventoryFromNautobot(baseline, {
        baseUrl: 'http://localhost:8080',
        token: 'tok',
        projectScope: 'alpha',
        fetchImpl: nb.fetchImpl
      });
      expect(pullAfterDelete.findings.some((f) => f.attributeKey === 'oob_prefix_vrf_binding')).toBe(
        true
      );

      // Cas 2 : liveDevices=[] et interface étrangère sans device.name -> ignorée (aucune fuite inter-projets)
      const scopedNoDevices = evaluateOobVrfDrift({
        baselineHydrated: baseline,
        scope: 'alpha',
        liveVrfs: [],
        liveDevices: [],
        liveInterfaces: [
          {
            id: 'if-beta',
            device: { id: 'beta-dev-only-id' },
            name: 'oob0',
            mgmt_only: true,
            vrf: null
          }
        ],
        driftBase: {
          projectId: 'proj-alpha',
          subjectId: 'sub-417-edge',
          decisionId: null,
          clauseRefs: [],
          outOfDecision: false,
          sourceEvent: 'test'
        },
        mutateBaseline: false
      });
      expect(scopedNoDevices.findings.filter((f) => f.attributeKey === 'oob_interface_vrf')).toEqual(
        []
      );
    });
  });
});
