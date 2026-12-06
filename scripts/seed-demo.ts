import { prisma } from '../src/lib/server/prisma.js';
import { loadOntologyCatalog } from '../src/lib/server/edp/ontologyClient.js';
import {
  computeRefinementCoverage,
  composeMultiAxisHydration,
  evaluateMultiAxisOracle
} from '../src/lib/server/edp/refinementCoverage.js';
import { syncHydratedInventoryToNautobot } from '../src/lib/server/edp/nautobotSync.js';

export const PROJECT_ID = 'lulu-avec-options-et-criteres-proposes';
export const SUBJECT_ID = 'sub_lulu-avec-options-et-criteres-proposes_89';
export const RETAINED_OPTION_ID = 'opt-1793311130542-wmhxr';
export const RETAINED_OPTION_TITLE =
  'Obligation de chiffrement IPsec ESP et médiation DEA pour les flux S6a Lot 3 ↔ Lot 1';

export const DETAILED_SPEC_MARKDOWN = `## 1. Contexte & Choix d'Architecture Validé (Socle L3)
- **Option retenue** : Obligation de chiffrement IPsec ESP et médiation DEA pour les flux S6a Lot 3 ↔ Lot 1
- **Motivation d'arbitrage** : c'est la bonne
- **Réversibilité & Conformité** : reversible · Compliant

## 2. Décomposition des Composants & Architecture Cible
- **Composant principal** : Obligation de chiffrement IPsec ESP et médiation DEA pour les flux S6a Lot 3 ↔ Lot 1
- **Rôle fonctionnel & principes clés** : Tout échange S6a initié par un MME tiers doit obligatoirement terminer son tunnel IPsec sur le SecGW-Lot1, puis être inspecté par le DEA-Lot1. Tous les flux directs vers le HSS-Lot1 doivent être chiffrés.
- **Modélisation exhaustive des objets (3GPP TS 28.620 NRM & TM Forum SID GB922)** :
  1. **Organisation Tiers (\`tenancy.Tenant\` / \`Party\`)** : \`org-lot3-mno\` (Opérateur Tiers Lot 3) & \`org-lot2-ran\` (Cellules Mobiles Lot 2).
  2. **Objet Externe Fictif (\`ExternalMMEFunction\`)** : \`ext-mme-lot3-01\` (Zone non-confiante \`ZONE-PARTNER-LOT3-UNTRUSTED\`).
  3. **Chaîne de Médiation Interne Lot 1** : \`secgw-lot1-01\` (Terminaison IPsec ESP) → \`dea-lot1-01\` (Filtrage Diameter S6a & Masquage Topologique) → \`hss-lot1-01\` (Cœur HSS Lot 1).

## 3. Interfaces, Protocoles & Matrice de Flux
- **Chiffrement & Sécurité** : Chiffrement matériel / logique de bout en bout (suites cryptographiques fortes \`IPsec-ESP-IKEv2\` / \`AES-256-GCM\` / \`DH-20-ECP384\` sur le tunnel \`tun-ipsec-esp-lot3-secgw1\` porté par le lien IP underlay \`link-ip-lot3-secgw1\`).
- **Médiation & Contrôle** : Passerelle dédiée de médiation (\`dea-lot1-01\`) pour l'isolation et la conformité aux exigences réglementaires sur le flux \`flow-s6a-lot3-to-hss1\`.
- **Séparation des zones** : Cloisonnement strict entre le périmètre Lot 1 (\`ZONE-DMZ-INTERCO-LOT1\`, \`ZONE-MEDIATION-SIGNALING-LOT1\`, \`ZONE-CORE-HSS-RESTRICTED\`) et les tiers (\`ZONE-PARTNER-LOT3-UNTRUSTED\`).

## 4. Exploitation, Supervision & Points de Vigilance
- **Supervision NOC** : Sondes de télémétrie temps réel (\`probe-noc-s6a-lot3\`, neutralisation des fausses alarmes cellules mobiles \`REQ-Lot1-1274\`) et contrat SLA d'hébergement (\`sla-lot3-hosting-s6a\`, démarcation \`REQ-Lot1-1343\`) réconciliés via le pivot \`tenant_ref = "org-lot3-mno"\`.
- **Haute Disponibilité** : Résilience électrique Dual-Feed 2N et bascule automatique VRRP/BFD sans rupture de service.`;

export async function seedDemo(client?: any) {
  const db = client || prisma;

  console.log('══════════════════════════════════════════════════════════════════════════════');
  console.log('🚀 ARCHINEX SEED:DEMO — Parcours Complet Bout-en-Bout (§14 Lulu Lot 3 ↔ Lot 1)');
  console.log('══════════════════════════════════════════════════════════════════════════════');

  // 0. Auto-initialisation si la base est neuve/vierge (Mode Autonome Self-Contained — SSOT relationnel #386)
  await db.project.upsert({
    where: { id: PROJECT_ID },
    create: {
      id: PROJECT_ID,
      title: 'Lulu (avec options et critères proposés)',
      shortName: 'Lulu §14 Démo',
      type: 'project_rfp',
      badge: 'Lulu · Démo Bout-en-Bout',
      description:
        "Programme national large bande PPDR (Mission Critical) au Luxembourg. Parcours complet d'arbitrage §14 Lot 3 ↔ Lot 1.",
      defaultSubjectId: SUBJECT_ID,
      status: 'active',
      strategy: JSON.stringify({
        objectives: [
          'Haute disponibilité 99,999 % et résilience géo-distribuée',
          'Chiffrement matériel de bout en bout et médiation DEA S6a',
          'Souveraineté des données et opérations (NIS2 / PSF)'
        ],
        principles: [
          'Standardisation 3GPP Release 17 / TS 28.620',
          'Architecture Zero-Trust avec mTLS et réconciliation SID GB922'
        ],
        constraints: [
          'Topologie 3 datacentres POST (RCE, RCS, RCW)',
          'Démarcation stricte : FRMCS confié aux CFL, réseaux MNO commerciaux au Lot 3'
        ]
      })
    },
    update: {
      defaultSubjectId: SUBJECT_ID
    }
  });

  await db.subject.upsert({
    where: { id: SUBJECT_ID },
    create: {
      id: SUBJECT_ID,
      projectId: PROJECT_ID,
      sectionRef: '§14',
      name: 'Hébergement Lots 2/3, RAN tiers et cellules mobiles : sécurité contre souplesse',
      domain: 'general',
      problemStatement:
        'Comment le Lot 1 expose-t-il aux Lots 2/3, aux RAN tiers (FRMCS, in-house) et aux cellules intermittentes un point d\'accès unique, sécurisé et supervisé, qui couvre l\'hébergement physique en datacentre et la connectivité logique, sans élargir le périmètre de sécurité du Lot 1 ni dégrader la supervision NOC ?',
      maturityLevel: 'L3_decided',
      deliberationStatus: 'arbitrated',
      waitingForRole: 'lead_architect',
      requirementRefs: JSON.stringify([
        'REQ-Lot1-557',
        'REQ-Lot1-701',
        'REQ-Lot1-711',
        'REQ-Lot1-1270',
        'REQ-Lot1-1274',
        'REQ-Lot1-1275',
        'REQ-Lot1-1276',
        'REQ-Lot1-1277',
        'REQ-Lot1-1278',
        'REQ-Lot1-1279',
        'REQ-Lot1-1343'
      ])
    },
    update: {
      maturityLevel: 'L3_decided',
      deliberationStatus: 'arbitrated'
    }
  });

  // Si la base ne contient aucun utilisateur démo, initialiser l'admin pour l'accès IHM direct
  const userCount = await db.user.count();
  if (userCount === 0) {
    const { default: bcrypt } = await import('bcryptjs');
    const adminPass = await bcrypt.hash('admin123', 10);
    await db.user.create({
      data: {
        id: 'usr_admin_001',
        name: 'Lead Architect (Admin)',
        email: 'admin@archinex.local',
        passwordHash: adminPass,
        role: 'admin',
        attributes: JSON.stringify({
          clearance: 3,
          department: 'Architecture & Systèmes',
          role: 'lead_architect',
          tags: ['internal']
        })
      }
    });
    await db.casbinRule.createMany({
      data: [
        { ptype: 'p', v0: 'admin', v1: '*', v2: '*' },
        { ptype: 'g', v0: 'usr_admin_001', v1: 'admin' }
      ]
    });
  }

  // 1. Positionner §14 comme sujet par défaut de l'engagement Lulu pour un accès immédiat
  console.log(`✅ [Phase 1 · Appropriation] Sujet par défaut positionné sur : ${SUBJECT_ID}`);
  console.log(`   Titre : §14 · Hébergement Lots 2/3, RAN tiers et cellules mobiles : sécurité contre souplesse`);

  // 2. Mettre à jour l'Option retenue et la Décision formelle en Phase 2 (Délibération)
  await db.option.upsert({
    where: { id: RETAINED_OPTION_ID },
    create: {
      id: RETAINED_OPTION_ID,
      subjectId: SUBJECT_ID,
      title: RETAINED_OPTION_TITLE,
      summary:
        'Tout échange S6a initié par un MME tiers doit obligatoirement terminer son tunnel IPsec sur le SecGW-Lot1, puis être inspecté par le DEA-Lot1. Tous les flux directs vers le HSS-Lot1 doivent être chiffrés.',
      origin: 'llm-proposed',
      status: 'retained',
      author: 'Architecte Sécurité Lot 1',
      role: 'lead_architect',
      productionMode: 'llm-proposed-human-approved'
    },
    update: {
      title: RETAINED_OPTION_TITLE,
      summary:
        'Tout échange S6a initié par un MME tiers doit obligatoirement terminer son tunnel IPsec sur le SecGW-Lot1, puis être inspecté par le DEA-Lot1. Tous les flux directs vers le HSS-Lot1 doivent être chiffrés.',
      status: 'retained'
    }
  });

  const HARDENED_OPTION_ID = 'opt-lulu-89-hardened-dh21';
  const HARDENED_OPTION_TITLE =
    'Durcissement PFS DH-21-ECP521 + AES-256-GCM & médiation DEA-Lot1 (ANSSI PPDR)';

  await db.option.upsert({
    where: { id: HARDENED_OPTION_ID },
    create: {
      id: HARDENED_OPTION_ID,
      subjectId: SUBJECT_ID,
      title: HARDENED_OPTION_TITLE,
      summary:
        'Évolution cryptographique du tunnel S6a (tun-ipsec-esp-lot3-secgw1) vers IKEv2 / AES-256-GCM / PFS DH-21-ECP521 sur SecGW-Lot1 avec médiation DEA-Lot1 et sonde NOC renforcée.',
      origin: 'human',
      status: 'proposed',
      author: 'Architecte Sécurité Lot 1',
      role: 'security_architect',
      productionMode: 'human-authored'
    },
    update: {
      title: HARDENED_OPTION_TITLE,
      summary:
        'Évolution cryptographique du tunnel S6a (tun-ipsec-esp-lot3-secgw1) vers IKEv2 / AES-256-GCM / PFS DH-21-ECP521 sur SecGW-Lot1 avec médiation DEA-Lot1 et sonde NOC renforcée.',
      status: 'proposed'
    }
  });

  const subjectCriteria = await db.criterion.findMany({ where: { subjectId: SUBJECT_ID } });
  for (const crit of subjectCriteria) {
    const evalId = `eval-${HARDENED_OPTION_ID}-${crit.id}`;
    await db.optionEvaluation.upsert({
      where: { id: evalId },
      create: {
        id: evalId,
        optionId: HARDENED_OPTION_ID,
        criterionId: crit.id,
        score: 2,
        justification:
          'Conforme au durcissement ANSSI PPDR (PFS DH-21-ECP521 + AES-256-GCM) sans contournement DEA-Lot1.',
        author: 'Architecte Sécurité Lot 1',
        role: 'security_architect',
        productionMode: 'human-authored'
      },
      update: {
        score: 2,
        justification:
          'Conforme au durcissement ANSSI PPDR (PFS DH-21-ECP521 + AES-256-GCM) sans contournement DEA-Lot1.'
      }
    });
  }

  const DECISION_RATIONALE =
    'Conforme aux exigences ANSSI RGS / NIS2 : terminaison IPsec ESP sur SecGW-Lot1 et médiation applicative DEA-Lot1 obligatoires sans exposition directe du HSS Lot 1.';

  const decisionRecord = await db.decision.upsert({
    where: { subjectId: SUBJECT_ID },
    create: {
      id: `dec-${SUBJECT_ID}`,
      subjectId: SUBJECT_ID,
      retainedOptionId: RETAINED_OPTION_ID,
      rationale: DECISION_RATIONALE,
      reversibility: 'reversible',
      arbiterId: 'Directeur Programme & Architecte Sécurité Lot 1',
      arbiterRole: 'lead_architect'
    },
    update: {
      retainedOptionId: RETAINED_OPTION_ID,
      rationale: DECISION_RATIONALE,
      reversibility: 'reversible',
      arbiterId: 'Directeur Programme & Architecte Sécurité Lot 1',
      arbiterRole: 'lead_architect'
    }
  });
  console.log(`✅ [Phase 2 · Délibération] Décision arbitrée : "${RETAINED_OPTION_TITLE}" (Motivation : "${decisionRecord.rationale}")`);

  // 3. Mettre à jour la Spécification Détaillée (Phase 3 HLD) dans SubjectDraft (SSOT relationnel #386)
  const existingDraft = await db.subjectDraft.findUnique({
    where: { subjectId: SUBJECT_ID }
  });
  const existingRetenu = existingDraft ? JSON.parse(existingDraft.retenu || '[]') : [];
  const existingSuppose = existingDraft ? JSON.parse(existingDraft.suppose || '[]') : [];
  const existingConflit = existingDraft ? JSON.parse(existingDraft.conflit || '[]') : [];
  const existingManque = existingDraft ? JSON.parse(existingDraft.manque || '[]') : [];

  const retenu =
    Array.isArray(existingRetenu) && existingRetenu.length > 0 ? existingRetenu : [RETAINED_OPTION_TITLE];
  const suppose =
    Array.isArray(existingSuppose) && existingSuppose.length > 0
      ? existingSuppose
      : [
          {
            text: 'Chiffrement IPsec ESP et médiation DEA S6a obligatoires',
            consequence: 'Terminaison IPsec sur SecGW-Lot1 et filtrage Diameter S6a sur DEA-Lot1',
            cost_hint: '+45 k€'
          }
        ];
  const conflit = Array.isArray(existingConflit) ? existingConflit : [];
  const manque = Array.isArray(existingManque) ? existingManque : [];

  await db.subjectDraft.upsert({
    where: { subjectId: SUBJECT_ID },
    create: {
      subjectId: SUBJECT_ID,
      isProvisional: false,
      retenu: JSON.stringify(retenu),
      suppose: JSON.stringify(suppose),
      conflit: JSON.stringify(conflit),
      manque: JSON.stringify(manque),
      detailedSpec: DETAILED_SPEC_MARKDOWN,
      updatedBy: 'Directeur Programme (seed:demo)',
      version: 1
    },
    update: {
      isProvisional: false,
      retenu: JSON.stringify(retenu),
      suppose: JSON.stringify(suppose),
      conflit: JSON.stringify(conflit),
      manque: JSON.stringify(manque),
      detailedSpec: DETAILED_SPEC_MARKDOWN,
      updatedBy: 'Directeur Programme (seed:demo)'
    }
  });

  await db.project.update({
    where: { id: PROJECT_ID },
    data: {
      defaultSubjectId: SUBJECT_ID
    }
  });

  // 3b. Énoncés épistémiques causaux + arguments de délibération sur §14 (Acte 2 & Acte 3 de la démo)
  const cryptoStmtId = 'st-lulu-89-crypto-profile';
  const secgwStmtId = 'st-lulu-89-secgw-termination';
  const slaStmtId = 'st-lulu-89-sla-s6a';

  const seededStatements = [
    {
      id: cryptoStmtId,
      subjectRef: 'tun-ipsec-esp-lot3-secgw1',
      predicate: 'Profil cryptographique IPsec-ESP-IKEv2 / AES-256-GCM / DH-20-ECP384 conforme ANSSI RGS',
      value: 'AES-256-GCM / DH-20-ECP384',
      basedOn: [] as string[],
      appliedRule: 'urn:archinex:kb:clause:anssi:rgs_pki_hierarchy',
      confidence: 'verified'
    },
    {
      id: secgwStmtId,
      subjectRef: 'secgw-lot1-01',
      predicate: 'Terminaison IPsec SecGW-Lot1 & médiation Diameter DEA-Lot1 validées pour flux S6a',
      value: 'SecGW-Lot1 -> DEA-Lot1 -> HSS-Lot1',
      basedOn: [cryptoStmtId],
      appliedRule: 'urn:archinex:kb:clause:3gpp:ts33_501_sec_s6a',
      confidence: 'designed'
    },
    {
      id: slaStmtId,
      subjectRef: 'sla-lot3-hosting-s6a',
      predicate: 'Engagement SLA S6a & supervision NOC probe-noc-s6a-lot3 conformes (REQ-Lot1-1274 / REQ-Lot1-1343)',
      value: '99,99 % / sonde active',
      basedOn: [secgwStmtId],
      appliedRule: 'REQ-Lot1-1343',
      confidence: 'designed'
    }
  ];

  for (const st of seededStatements) {
    await db.statement.upsert({
      where: { id: st.id },
      create: {
        id: st.id,
        projectId: PROJECT_ID,
        subjectId: SUBJECT_ID,
        section: '§14',
        subjectRef: st.subjectRef,
        predicate: st.predicate,
        value: st.value,
        basedOn: JSON.stringify(st.basedOn),
        appliedRule: st.appliedRule,
        author: 'Directeur Programme & Architecte Sécurité Lot 1',
        role: 'lead_architect',
        productionMode: 'human-authored',
        confidence: st.confidence,
        subjectLevel: 'L3_decided',
        status: 'active'
      },
      update: {
        subjectId: SUBJECT_ID,
        subjectRef: st.subjectRef,
        predicate: st.predicate,
        value: st.value,
        basedOn: JSON.stringify(st.basedOn),
        appliedRule: st.appliedRule,
        confidence: st.confidence,
        subjectLevel: 'L3_decided',
        status: 'active'
      }
    });
  }

  for (const link of [
    { statementId: secgwStmtId, antecedentId: cryptoStmtId },
    { statementId: slaStmtId, antecedentId: secgwStmtId }
  ]) {
    await db.statementAntecedent.upsert({
      where: {
        statementId_antecedentId: {
          statementId: link.statementId,
          antecedentId: link.antecedentId
        }
      },
      create: link,
      update: {}
    });
  }

  // Liens causaux inter-sujets pour la cascade (si les sujets connexes existent via seed-demo-rich)
  for (const crossLink of [
    { statementId: 'rich-st-SUBJ-LULU-05-0', antecedentId: cryptoStmtId },
    { statementId: 'rich-st-SUBJ-LULU-06-0', antecedentId: secgwStmtId }
  ]) {
    const depRow = await db.statement.findUnique({ where: { id: crossLink.statementId } });
    if (depRow) {
      let existingBasedOn: string[] = [];
      try {
        existingBasedOn = JSON.parse(depRow.basedOn || '[]');
      } catch {
        existingBasedOn = [];
      }
      if (!existingBasedOn.includes(crossLink.antecedentId)) {
        await db.statement.update({
          where: { id: crossLink.statementId },
          data: { basedOn: JSON.stringify([...existingBasedOn, crossLink.antecedentId]) }
        });
      }
      await db.statementAntecedent.upsert({
        where: {
          statementId_antecedentId: {
            statementId: crossLink.statementId,
            antecedentId: crossLink.antecedentId
          }
        },
        create: crossLink,
        update: {}
      });
    }
  }

  await db.argument.upsert({
    where: { id: 'arg-lulu-89-crypto-support' },
    create: {
      id: 'arg-lulu-89-crypto-support',
      subjectId: SUBJECT_ID,
      optionId: RETAINED_OPTION_ID,
      stance: 'support',
      claim: 'Conformité du profil crypto tun-ipsec-esp-lot3-secgw1 (IPsec-ESP-IKEv2 / AES-256-GCM / DH-20-ECP384)',
      grounds: 'Conforme à la doctrine ANSSI RGS / NIS2 pour le raccordement S6a Lot 3 ↔ Lot 1 via SecGW-Lot1 et DEA-Lot1.',
      kbRefs: JSON.stringify(['urn:archinex:kb:clause:3gpp:ts33_501_sec_s6a', 'urn:archinex:kb:clause:nis2:art21_crypto']),
      confidence: 'verified',
      author: 'Architecte Sécurité Lot 1',
      authorKind: 'human',
      productionMode: 'human-authored',
      round: 1,
      resolution: 'open'
    },
    update: {
      optionId: RETAINED_OPTION_ID,
      stance: 'support',
      claim: 'Conformité du profil crypto tun-ipsec-esp-lot3-secgw1 (IPsec-ESP-IKEv2 / AES-256-GCM / DH-20-ECP384)',
      resolution: 'open'
    }
  });

  await db.argument.upsert({
    where: { id: 'arg-lulu-89-kb-verify' },
    create: {
      id: 'arg-lulu-89-kb-verify',
      subjectId: SUBJECT_ID,
      optionId: RETAINED_OPTION_ID,
      stance: 'verification',
      verdict: 'compliant',
      claim: 'Vérification Knowledge Hub / OPA : médiation DEA-Lot1 obligatoire sans contournement direct vers HSS-Lot1',
      grounds: 'Règles multi_axis_refinement.rego et clauses 3GPP TS 33.501 vérifiées sur l’option retenue.',
      kbRefs: JSON.stringify(['REQ-Lot1-1343', 'urn:archinex:kb:clause:3gpp:ts33_501_sec_s6a']),
      confidence: 'certified',
      author: 'Oracle OPA / KB Verifier',
      authorKind: 'agent:verifier',
      productionMode: 'llm-derived',
      round: 1,
      resolution: 'open'
    },
    update: {
      optionId: RETAINED_OPTION_ID,
      verdict: 'compliant',
      resolution: 'open'
    }
  });
  console.log(`✅ [Phase 3 · Spécification HLD] Spécification L3/L4, chaîne causale épistémique (3 énoncés) et arguments §14 enregistrés`);

  // 4. Phase 4 : Raffinement Ontologique Multi-Axes, Hydratation Exhaustive (7 classes d'objets) & Oracle OPA
  // Le scénario « Lulu » est de la donnée de projet : elle ne vit pas dans l'ontologie du Hub mais dans une extension
  // appliquée par-dessus (identifiants d'exigences, graphe de réconciliation). Sans extension désignée, la démo prend
  // celle du scénario.
  process.env.ARCHINEX_ONTOLOGY_PROJECT_OVERLAY ??= 'tests/fixtures/edp/ontology_project_overlay.lulu.json';
  const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });

  // Liaisons de la démo sur la révision COURANTE de chaque entité du catalogue (le Hub fait évoluer les révisions).
  const demoBindings = [
    'urn:archinex:ontology:infrastructure:server:baremetal',
    'urn:archinex:ontology:infrastructure:compute:suse_telco_cloud_sylva',
    'urn:archinex:ontology:telecom:network:oob',
    'urn:archinex:ontology:telecom:network:spine_leaf_evpn',
    'urn:archinex:ontology:security:crypto:ipsec_ikev2_aes256',
    'urn:archinex:ontology:security:zone:oam',
    'urn:archinex:ontology:security:zone:user_plane',
    'urn:archinex:ontology:platform:env:iso_prod_3tiers',
    'urn:archinex:ontology:facilities:power:dual_feed_2n'
  ].map((urn) => ({ urn, revision: catalog.entities[urn].revision }));

  const coverage = computeRefinementCoverage(
    {
      subjectId: SUBJECT_ID,
      title: '§14 · Hébergement Lots 2/3, RAN tiers et cellules mobiles : sécurité contre souplesse',
      problem:
        'Comment héberger et interconnecter les équipements des Lots 2/3 (MME tiers, RAN, cellules mobiles) tout en garantissant le chiffrement IPsec ESP, la médiation DEA S6a et la réconciliation SLA/NOC ?',
      decisionText: RETAINED_OPTION_TITLE,
      detailedSpec: DETAILED_SPEC_MARKDOWN,
      explicitBindings: demoBindings,
      autoBindFromText: true,
      selectedConceptUrn: 'AUTO'
    },
    catalog
  );

  const hydratedInventory = composeMultiAxisHydration(
    SUBJECT_ID,
    coverage.composedBindings,
    catalog,
    {}
  );

  const oracleEval = await evaluateMultiAxisOracle(
    hydratedInventory,
    coverage.composedBindings,
    catalog
  );

  const edpId = `EDP-${SUBJECT_ID}`;
  const edpPayload = {
    metadata: {
      id: edpId,
      title: `EDP §14 · Chiffrement IPsec ESP, Médiation DEA S6a & Réconciliation Lot 3 ↔ Lot 1`,
      status: 'proposed',
      revision: 1
    },
    selectedConceptUrn: 'AUTO',
    decision_context: {
      problem:
        'Garantir l’étanchéité cryptographique (IPsec ESP) et protocolaire (DEA S6a) entre le Lot 3 tiers et le cœur Lot 1 (HSS) tout en réconciliant l’inventaire, le SLA et le monitoring NOC.',
      decision: RETAINED_OPTION_TITLE,
      tradeoffs: [
        'Cumul multi-cluster SUSE Telco Cloud & Sylva : Pool SR-IOV/DPDK (SecGW/DEA) + Pool Standard NIS2',
        'Modélisation exhaustive 3GPP TS 28.620 NRM (ExternalMMEFunction) + TM Forum SID GB922 (Party/SLA/Probe)',
        'Réconciliation déterministe par clé pivot tenant_ref = "org-lot3-mno" vérifiée par OPA Rego'
      ],
      ontology_bindings: coverage.composedBindings
    },
    refinementCoverage: coverage,
    hydratedInventory,
    lldOverrides: {},
    lastVerdict: {
      verdict: oracleEval.verdict,
      verified_at: new Date().toISOString(),
      violations: oracleEval.violationMessages,
      detailedViolations: oracleEval.violations,
      ontologyFingerprint: oracleEval.ontologyFingerprint,
      mutation_score: 100
    },
    verification_oracle: {
      engine: 'opa',
      entrypoint: 'data.archinex.edp.multiaxis.evaluation',
      policy_files: [{ filename: 'edp/policies/multi_axis_refinement.rego' }]
    },
    provenance: {
      production_mode: 'llm-proposed-human-approved',
      created_at: new Date().toISOString()
    }
  };

  await (db as any).executableDecisionPackage.upsert({
    where: { id: edpId },
    create: {
      id: edpId,
      subjectId: SUBJECT_ID,
      decisionId: decisionRecord.id,
      status: 'proposed',
      revision: 1,
      productionMode: 'llm-proposed-human-approved',
      policyHash: oracleEval.ontologyFingerprint,
      content: JSON.stringify(edpPayload)
    },
    update: {
      subjectId: SUBJECT_ID,
      decisionId: decisionRecord.id,
      policyHash: oracleEval.ontologyFingerprint,
      content: JSON.stringify(edpPayload)
    }
  });

  const rg = hydratedInventory.reconciliation_graph;
  console.log(`✅ [Phase 4 · Raffinement, Hydratation & Réconciliation] EDP persisté : ${edpId}`);
  console.log(`   • Axes KAOS couverts         : ${coverage.metrics.coveredExecutableAxes}/${coverage.metrics.totalMandatoryAxes} (${coverage.metrics.axisCoveragePercent}%)`);
  console.log(`   • Pools Sylva hydratés       : ${hydratedInventory.nautobot_planned_devices.map((d: any) => `${d.name} [${d.cluster_pool}]`).join(' + ')}`);
  console.log(`   • Pivot de Réconciliation    : tenant_ref = "${rg.pivot_tenant_id}"`);
  console.log(`   • 7 Classes d'Objets Liées   :`);
  console.log(`     1. Organisations Tiers     : ${rg.partner_organizations.map((o: any) => o.id).join(', ')}`);
  console.log(`     2. Objets Externes 3GPP    : ${rg.external_shadow_nodes.map((n: any) => `${n.id} (${n.nrm_3gpp_class})`).join(', ')}`);
  console.log(`     3. Médiation & Cœur Lot 1  : ${rg.internal_mediation_nodes.map((n: any) => n.id).join(' → ')}`);
  console.log(`     4. Lien IP Underlay        : ${rg.ip_underlay_links.map((l: any) => `${l.id} (${l.subnet})`).join(', ')}`);
  console.log(`     5. Tunnel IPsec ESP        : ${rg.ipsec_tunnels.map((t: any) => `${t.id} (${t.cipher_suite})`).join(', ')}`);
  console.log(`     6. Flux Service S6a        : ${rg.service_mediation_flows.map((f: any) => `${f.id} [hops: ${f.mandatory_mediation_hops.join(' -> ')}]`).join(', ')}`);
  console.log(`     7. Contrats SLA & NOC      : ${rg.sla_and_monitoring_contracts.map((c: any) => `${c.id} (${c.requirement_ref})`).join(', ')}`);
  console.log(`   • Verdict Oracle OPA Rego    : ${oracleEval.verdict.toUpperCase()} (${oracleEval.violations.length} violation, ${oracleEval.evaluatedAxesCount} feuilles évaluées)`);

  const nbSync = await syncHydratedInventoryToNautobot(hydratedInventory);
  if (nbSync.reachable) {
    console.log(`✅ [Nautobot 2.x SSoT Live Sync] Synchronisation réussie sur http://localhost:8080 :`);
    console.log(`   • Tenants synchronisés       : ${nbSync.tenantsSynced} (${nbSync.urls.tenants})`);
    console.log(`   • Circuits synchronisés      : ${nbSync.circuitsSynced} (${nbSync.urls.circuits})`);
    console.log(`   • Préfixes IP & VLAN         : ${nbSync.prefixesSynced} préfixe(s), ${nbSync.vlansSynced} VLAN (${nbSync.urls.prefixes})`);
    console.log(`   • Équipements DCIM           : ${nbSync.devicesSynced} (${nbSync.urls.devices})`);
    if (nbSync.errors.length > 0) {
      console.log(`   ⚠️ Avertissements Nautobot   : ${nbSync.errors.join(' | ')}`);
    }
  } else {
    console.log(`ℹ️ [Nautobot SSoT] Conteneur Nautobot non joignable sur http://localhost:8080 (inventaire persisté localement).`);
  }
  console.log('══════════════════════════════════════════════════════════════════════════════');

  return {
    projectId: PROJECT_ID,
    subjectId: SUBJECT_ID,
    decisionRecord,
    coverage,
    hydratedInventory,
    oracleEval,
    edpId,
    nbSync
  };
}

export async function main() {
  return seedDemo(prisma);
}

const isDirectCli =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  (process.argv[1].endsWith('seed-demo.ts') || process.argv[1].endsWith('seed-demo.js'));

if (isDirectCli) {
  main()
    .catch((err) => {
      console.error('❌ Erreur lors du seed:demo :', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
