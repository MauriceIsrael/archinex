import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { NAUTOBOT_PLANNED_EXTRACT_QUERY, buildNautobotPlannedExtractRequest } from '../../src/lib/server/edp/nautobotPlannedExtract.js';

describe('EDP Integrator Tools Docker Stack Contract', () => {
  const deployDir = resolve(process.cwd(), 'deploy/integrator-tools');

  it('fournit tous les fichiers d infrastructure requis', () => {
    expect(existsSync(resolve(deployDir, 'compose.yml'))).toBe(true);
    expect(existsSync(resolve(deployDir, 'seed-nautobot.py'))).toBe(true);
    expect(existsSync(resolve(deployDir, 'tools.ps1'))).toBe(true);
    expect(existsSync(resolve(deployDir, 'tools.sh'))).toBe(true);
    expect(existsSync(resolve(deployDir, 'README.md'))).toBe(true);
  });

  it('définit tous les services nécessaires dans compose.yml avec leurs ports canoniques', () => {
    const composeContent = readFileSync(resolve(deployDir, 'compose.yml'), 'utf-8');

    expect(composeContent).toContain('name: archinex-integrator-tools');
    expect(composeContent).toContain('nautobot-db:');
    expect(composeContent).toContain('nautobot-redis:');
    expect(composeContent).toContain('nautobot:');
    expect(composeContent).toContain('nautobot-worker:');
    expect(composeContent).toContain('batfish:');
    expect(composeContent).toContain('opa:');
    expect(composeContent).toContain('sushy-emulator:');
    expect(composeContent).toContain('openbao:');
    expect(composeContent).toContain('keycloak:');
    expect(composeContent).toContain('zot:');
    expect(composeContent).toContain('trivy:');
    expect(composeContent).toContain('dns:');
    expect(composeContent).toContain('forgejo:');

    expect(composeContent).toContain('ghcr.io/nautobot/nautobot:3.2-py3.12');
    expect(composeContent).not.toContain('2.2-py3.11');

    // Vérification des ports canoniques
    expect(composeContent).toContain('8080:8080');
    expect(composeContent).toContain('9997:9997');
    expect(composeContent).toContain('8181:8181');
    expect(composeContent).toContain('8001:8000');
    expect(composeContent).toContain('5433:5432');
    expect(composeContent).toContain('6380:6379');
    expect(composeContent).toContain('8200:8200');
    expect(composeContent).toContain('8085:8080');
    expect(composeContent).toContain('5000:5000');
    expect(composeContent).toContain('4954:4954');
    expect(composeContent).toContain('5380:5380');
    expect(composeContent).toContain('15353:53/udp');
    expect(composeContent).toContain('3001:3000');
    expect(composeContent).toContain('2222:22');
  });

  it('aligne le token superuser Nautobot avec la configuration des adaptateurs', () => {
    const composeContent = readFileSync(resolve(deployDir, 'compose.yml'), 'utf-8');
    expect(composeContent).toContain('0123456789abcdef0123456789abcdef01234567');
  });

  it('configure le seed Nautobot pour respecter l extraction GraphQL et les IP RFC 5737', () => {
    const seedContent = readFileSync(resolve(deployDir, 'seed-nautobot.py'), 'utf-8');

    // La requête GraphQL doit être paramétrée par $site_slug sans aucun site codé en dur (ADR-017 / #411) et compatible Nautobot 3.x (#454)
    expect(NAUTOBOT_PLANNED_EXTRACT_QUERY).toContain('$site_slug: [String]');
    expect(NAUTOBOT_PLANNED_EXTRACT_QUERY).toContain('status: ["Planned"]');
    expect(NAUTOBOT_PLANNED_EXTRACT_QUERY).toContain('vrfs {');
    expect(NAUTOBOT_PLANNED_EXTRACT_QUERY).not.toContain('pop-valmondois');
    const req = buildNautobotPlannedExtractRequest(['pop-valmondois']);
    expect(req.variables.site_slug).toEqual(['pop-valmondois']);
    expect(seedContent).toContain('pop-valmondois');
    expect(seedContent).toContain('loc_type.content_types');
    expect(seedContent).toContain('Namespace.objects.filter(name="Global")');

    // Doit déclarer le rôle et le statut Planned
    expect(seedContent).toContain('telco-baremetal-worker');
    expect(seedContent).toContain('srv-telco-bm-01');
    expect(seedContent).toContain('Planned');

    // Doit assigner l IP RFC 5737 (pureté d intention)
    expect(seedContent).toContain('192.0.2.10/24');
    expect(seedContent).toContain('bmc');
  });
});
