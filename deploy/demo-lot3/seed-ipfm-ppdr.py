"""Enrichit IP Flow Manager avec la topologie routée, les démarcations et les flux métier
Lulu Lot 1 <-> Lot 3 (PPDR) après l'import ARM 1.6 d'Archinex.

Idempotent : ignore les objets déjà existants (par nom/application) et ne nécessite
aucune modification d'IP-flow-mngt.
"""
import json
import os
import urllib.error
import urllib.request

IPFM_URL = os.environ.get("IPFM_URL", "http://ipfm-backend:8000").rstrip("/")


def req(method: str, path: str, payload=None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    r = urllib.request.Request(f"{IPFM_URL}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(r, timeout=10) as resp:
            body = resp.read().decode("utf-8")
            return resp.status, json.loads(body) if body else None
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", errors="ignore")


def main():
    _, zones = req("GET", "/topology/zones")
    zone_by_name = {z["name"]: z["id"] for z in (zones or []) if isinstance(z, dict)}

    _, existing_nets = req("GET", "/topology/networks")
    net_by_name = {n["name"]: n["id"] for n in (existing_nets or []) if isinstance(n, dict)}

    networks_spec = [
        ("NET-PARTNER-LOT3-MME", "172.16.30.0/24", "ZONE-PARTNER-LOT3-UNTRUSTED", None, "172.16.30.1", "Réseau MME opérateur tiers Lot 3"),
        ("NET-INTERCO-LOT3-SECGW", "100.64.14.0/30", "ZONE-DMZ-INTERCO-LOT1", 1403, "100.64.14.1", "Lien IP underlay Lot 3 <-> SecGW Lot 1"),
        ("NET-MEDIATION-DEA-S6A", "10.30.14.0/24", "ZONE-MEDIATION-SIGNALING-LOT1", 1410, "10.30.14.1", "Zone de médiation Diameter DEA S6a"),
        ("NET-WLAN-OFFLOAD-DMZ", "10.30.20.0/24", "ZONE-DMZ-INTERCO-LOT1", 1412, "10.30.20.1", "Cloisonnement Wi-Fi / WLAN Offload (§4.2)"),
        ("NET-CORE-HSS-RESTRICTED", "10.40.10.0/24", "ZONE-CORE-HSS-RESTRICTED", 1420, "10.40.10.1", "Cœur HSS/UDR/UPF Lot 1 restreint (§4.1)"),
        ("NET-ESIM-HSM-FIPS", "10.40.50.0/24", "ZONE-CORE-HSS-RESTRICTED", 1450, "10.40.50.1", "Enclave eSIM SM-DP+ & HSM FIPS 140-3 L3 (§4.5)"),
        ("NET-PTP-HOLDOVER-SYNC", "10.20.30.0/24", "ZONE-CORE-HSS-RESTRICTED", 1430, "10.20.30.1", "Plan synchronisation PTP G.8275.1 / Holdover 30j (§4.3)"),
        ("NET-RAN-MOBILE-LOT2", "172.16.40.0/24", "ZONE-RAN-MOBILE-UNTRUSTED", None, "172.16.40.1", "Cellules mobiles intermittentes Lot 2"),
        ("NET-OOB-SYLVA-MGMT", "10.20.0.0/24", "ZONE-DMZ-INTERCO-LOT1", 1020, "10.20.0.1", "Réseau OAM / EMS FCAPS / NOC & SIEM (§4.4)"),
    ]
    for name, cidr, zname, vlan_id, gw, desc in networks_spec:
        if name in net_by_name:
            continue
        zid = zone_by_name.get(zname)
        if not zid:
            continue
        payload = {"name": name, "cidr": cidr, "zone_id": zid, "gateway": gw, "description": desc}
        if vlan_id is not None:
            payload["vlan_id"] = vlan_id
        status, res = req("POST", "/topology/networks", payload)
        if status in (200, 201) and isinstance(res, dict):
            net_by_name[name] = res["id"]

    _, existing_pz = req("GET", "/org/physical-zones")
    pz_by_name = {p["name"]: p["id"] for p in (existing_pz or []) if isinstance(p, dict)}
    for pz_name, pz_type, pz_loc, pz_desc in [
        ("Opérateur Tiers Lot 3 (MNO)", "partner", "Externe — Lot 3", "Périmètre MNO tiers (ext-mme-lot3-01)"),
        ("RAN Mobile Lot 2", "partner", "Externe — Lot 2", "Cellules mobiles intermittentes (ext-ran-cell-mobile-01)"),
        ("Cœur de Réseau Lot 1 (POST DC)", "datacenter", "POST RCE/RCS/RCW", "Chaîne de médiation, cœur 5G & supervision NOC/SOC Lot 1"),
        ("POST DC RCE (Gasperich)", "datacenter", "Luxembourg — RCE", "Site actif principal Tier IV (Cœur 5GC, UDR, WLAN)"),
        ("POST DC RCS (Bettembourg)", "datacenter", "Luxembourg — RCS", "Site actif miroir Tier IV (PTP Holdover, EMS FCAPS, EUCCS)"),
        ("POST DC RCW (Windhof)", "datacenter", "Luxembourg — RCW", "Site quorum & enclave souveraine eSIM SM-DP+ / HSM"),
    ]:
        if pz_name not in pz_by_name:
            st, res = req("POST", "/org/physical-zones", {
                "name": pz_name,
                "type": pz_type,
                "location": pz_loc,
                "description": pz_desc,
            })
            if st in (200, 201) and isinstance(res, dict) and "id" in res:
                pz_by_name[pz_name] = res["id"]

    _, existing_eq = req("GET", "/topology/equipment")
    eq_by_name = {e["name"]: e["id"] for e in (existing_eq or []) if isinstance(e, dict)}
    eq_obj_by_name = {e["name"]: e for e in (existing_eq or []) if isinstance(e, dict)}

    for eq_name, eq_type, vendor in [
        ("upf-lot1-01", "router", "Sylva-CNF"),
        ("noc-ems-01", "server", "Lulu-NOC"),
        ("siem-soc-01", "server", "Lulu-SOC"),
    ]:
        if eq_name not in eq_by_name:
            status, res = req("POST", "/topology/equipment", {
                "name": eq_name,
                "type": eq_type,
                "vendor": vendor,
                "description": f"Nœud cœur/supervision {eq_name} (Demolulu Lot 1)",
            })
            if status in (200, 201) and isinstance(res, dict):
                eq_by_name[eq_name] = res["id"]
                eq_obj_by_name[eq_name] = res

    # Rattacher chaque équipement Lot 3 / Lot 1 à sa zone logique + zone physique + IP pour l'affichage graphe
    eq_placements = [
        ("ext-mme-lot3-01", "ZONE-PARTNER-LOT3-UNTRUSTED", "Opérateur Tiers Lot 3 (MNO)", "172.16.30.10", "MME Tiers Lot 3 (ExternalMMEFunction)"),
        ("ext-ran-cell-mobile-01", "ZONE-RAN-MOBILE-UNTRUSTED", "RAN Mobile Lot 2", "172.16.40.10", "RAN Mobile Tiers Lot 2 (ExternalENodeBFunction)"),
        ("secgw-lot1-01", "ZONE-DMZ-INTERCO-LOT1", "Cœur de Réseau Lot 1 (POST DC)", "100.64.14.2", "Passerelle IPsec ESP Lot 1 (SecGW-Lot1)"),
        ("dea-lot1-01", "ZONE-MEDIATION-SIGNALING-LOT1", "Cœur de Réseau Lot 1 (POST DC)", "10.30.14.10", "Médiation Diameter S6a Lot 1 (DEA-Lot1)"),
        ("hss-lot1-01", "ZONE-CORE-HSS-RESTRICTED", "Cœur de Réseau Lot 1 (POST DC)", "10.40.10.20", "Cœur Abonnés HSS Lot 1 (HSS-Lot1)"),
        ("upf-lot1-01", "ZONE-CORE-HSS-RESTRICTED", "Cœur de Réseau Lot 1 (POST DC)", "10.40.10.30", "Plan Usager 5G UPF Lot 1"),
        ("srv-proposes-89-01", "ZONE-DMZ-INTERCO-LOT1", "Cœur de Réseau Lot 1 (POST DC)", "10.20.0.10", "Serveur Bare-Metal Sylva Lot 1"),
        ("noc-ems-01", "ZONE-DMZ-INTERCO-LOT1", "Cœur de Réseau Lot 1 (POST DC)", "10.20.0.50", "Hyperviseur NOC / EMS Lot 1"),
        ("siem-soc-01", "ZONE-DMZ-INTERCO-LOT1", "Cœur de Réseau Lot 1 (POST DC)", "10.20.0.60", "Collecteur Logs SIEM/SOC Lot 1"),
        ("srv-subj-lulu-01-01", "ZONE-CORE-HSS-RESTRICTED", "POST DC RCE (Gasperich)", "10.40.10.40", "Cœur 5GC CCDM / UDR géorépliqué (§4.1)"),
        ("srv-subj-lulu-02-01", "ZONE-DMZ-INTERCO-LOT1", "POST DC RCE (Gasperich)", "10.30.20.10", "Passerelle Isolation WLAN Offload (§4.2)"),
        ("srv-subj-lulu-03-01", "ZONE-CORE-HSS-RESTRICTED", "POST DC RCS (Bettembourg)", "10.20.30.10", "Horloge Rubidium/OCXO PTP Holdover 30j (§4.3)"),
        ("srv-subj-lulu-04-01", "ZONE-MEDIATION-SIGNALING-LOT1", "POST DC RCS (Bettembourg)", "10.20.0.51", "Médiation FCAPS EMS TS 28.532 (§4.4)"),
        ("srv-subj-lulu-05-01", "ZONE-CORE-HSS-RESTRICTED", "POST DC RCW (Windhof)", "10.40.50.10", "eSIM SM-DP+ GSMA SGP.22 (§4.5)"),
        ("srv-subj-lulu-05-02", "ZONE-CORE-HSS-RESTRICTED", "POST DC RCW (Windhof)", "10.40.50.11", "HSM FIPS 140-3 L3 4-Yeux (§4.5)"),
        ("srv-subj-lulu-06-01", "ZONE-DMZ-INTERCO-LOT1", "POST DC RCS (Bettembourg)", "100.64.14.6", "Passerelle Démarcation EUCCS Lot 3 (§4.6)"),
    ]
    for eq_name, lz_name, pz_name, mgmt_ip, desc in eq_placements:
        eq_id = eq_by_name.get(eq_name)
        if not eq_id:
            continue
        cur = eq_obj_by_name.get(eq_name, {})
        payload = {
            "name": eq_name,
            "type": cur.get("type") or "server",
            "vendor": cur.get("vendor") or "Sylva",
            "model": cur.get("model") or "",
            "management_ip": mgmt_ip,
            "description": desc,
        }
        if lz_name in zone_by_name:
            payload["logical_zone_id"] = zone_by_name[lz_name]
        if pz_name in pz_by_name:
            payload["physical_zone_id"] = pz_by_name[pz_name]
        req("PUT", f"/topology/equipment/{eq_id}", payload)

    iface_ids = {}
    interfaces_spec = [
        ("ext-mme-lot3-01", "NET-PARTNER-LOT3-MME", "eth0-s6a", "172.16.30.10", "access"),
        ("secgw-lot1-01", "NET-INTERCO-LOT3-SECGW", "eth0-wan-lot3", "100.64.14.2", "wan"),
        ("secgw-lot1-01", "NET-MEDIATION-DEA-S6A", "eth1-dmz-dea", "10.30.14.2", "internal"),
        ("dea-lot1-01", "NET-MEDIATION-DEA-S6A", "eth0-s6a-in", "10.30.14.10", "internal"),
        ("hss-lot1-01", "NET-CORE-HSS-RESTRICTED", "eth0-s6a-core", "10.40.10.20", "core"),
        ("upf-lot1-01", "NET-CORE-HSS-RESTRICTED", "eth0-n3", "10.40.10.30", "core"),
        ("ext-ran-cell-mobile-01", "NET-RAN-MOBILE-LOT2", "eth0-ran", "172.16.40.10", "access"),
        ("srv-proposes-89-01", "NET-OOB-SYLVA-MGMT", "oob0", "10.20.0.10", "management"),
        ("noc-ems-01", "NET-OOB-SYLVA-MGMT", "eth0-noc", "10.20.0.50", "management"),
        ("siem-soc-01", "NET-OOB-SYLVA-MGMT", "eth0-siem", "10.20.0.60", "management"),
        ("srv-subj-lulu-01-01", "NET-CORE-HSS-RESTRICTED", "eth0-udr", "10.40.10.40", "core"),
        ("srv-subj-lulu-02-01", "NET-WLAN-OFFLOAD-DMZ", "eth0-wlan", "10.30.20.10", "internal"),
        ("srv-subj-lulu-03-01", "NET-PTP-HOLDOVER-SYNC", "eth0-ptp", "10.20.30.10", "management"),
        ("srv-subj-lulu-04-01", "NET-OOB-SYLVA-MGMT", "eth0-ems", "10.20.0.51", "management"),
        ("srv-subj-lulu-05-01", "NET-ESIM-HSM-FIPS", "eth0-smdp", "10.40.50.10", "core"),
        ("srv-subj-lulu-05-02", "NET-ESIM-HSM-FIPS", "eth0-hsm", "10.40.50.11", "core"),
        ("srv-subj-lulu-06-01", "NET-INTERCO-LOT3-SECGW", "eth0-euccs", "100.64.14.6", "wan"),
    ]
    for eq_name, net_name, if_name, ip_addr, role in interfaces_spec:
        eq_id = eq_by_name.get(eq_name)
        net_id = net_by_name.get(net_name)
        if not eq_id or not net_id:
            continue
        status, res = req("POST", "/topology/interfaces", {
            "equipment_id": eq_id,
            "network_id": net_id,
            "interface_name": if_name,
            "ip_address": ip_addr,
            "role": role,
        })
        if status in (200, 201) and isinstance(res, dict) and "id" in res:
            iface_ids[(eq_name, if_name)] = res["id"]

    _, existing_links = req("GET", "/topology/links")
    existing_link_pairs = {
        tuple(sorted([l.get("equipment_a_id"), l.get("equipment_b_id")]))
        for l in (existing_links or [])
        if isinstance(l, dict) and l.get("equipment_a_id") and l.get("equipment_b_id")
    }
    links_spec = [
        ("ext-mme-lot3-01", "eth0-s6a", "secgw-lot1-01", "eth0-wan-lot3", "ipsec", "Underlay Lot 3 + Tunnel tun-ipsec-esp-lot3-secgw1 (AES-256-GCM / DH-20)"),
        ("secgw-lot1-01", "eth1-dmz-dea", "dea-lot1-01", "eth0-s6a-in", "routed", "Médiation SecGW-Lot1 -> DEA-Lot1 (Inspection Diameter S6a)"),
        ("dea-lot1-01", "eth0-s6a-in", "hss-lot1-01", "eth0-s6a-core", "routed", "Flux S6a médié DEA-Lot1 -> HSS-Lot1"),
        ("ext-ran-cell-mobile-01", "eth0-ran", "secgw-lot1-01", "eth0-wan-lot3", "ipsec", "Raccordement RAN Mobile Lot 2 -> SecGW-Lot1"),
        ("secgw-lot1-01", "eth1-dmz-dea", "upf-lot1-01", "eth0-n3", "routed", "Plan usager UPF N3 (DPDK/SR-IOV)"),
        ("srv-proposes-89-01", "oob0", "noc-ems-01", "eth0-noc", "oam", "Supervision NOC & sonde probe-noc-s6a-lot3"),
        ("srv-proposes-89-01", "oob0", "siem-soc-01", "eth0-siem", "oam", "Collecte logs sécurisés SIEM/SOC NIS2"),
        ("srv-subj-lulu-01-01", "eth0-udr", "hss-lot1-01", "eth0-s6a-core", "routed", "Réplication synchrone UDR RCE <-> HSS (§4.1)"),
        ("srv-subj-lulu-02-01", "eth0-wlan", "secgw-lot1-01", "eth0-wan-lot3", "routed", "Cloisonnement Wi-Fi Offload -> SecGW (§4.2)"),
        ("srv-subj-lulu-03-01", "eth0-ptp", "srv-subj-lulu-01-01", "eth0-udr", "oam", "Synchronisation PTP G.8275.1 Holdover 30j (§4.3)"),
        ("srv-subj-lulu-04-01", "eth0-ems", "noc-ems-01", "eth0-noc", "oam", "Médiation FCAPS EMS TS 28.532 -> NOC (§4.4)"),
        ("srv-subj-lulu-05-01", "eth0-smdp", "srv-subj-lulu-05-02", "eth0-hsm", "routed", "Provisioning eSIM SGP.22 <-> HSM FIPS 140-3 L3 (§4.5)"),
        ("srv-subj-lulu-05-01", "eth0-smdp", "hss-lot1-01", "eth0-s6a-core", "routed", "Profils abonnés eSIM -> HSS-Lot1 (§4.5)"),
        ("srv-subj-lulu-06-01", "eth0-euccs", "secgw-lot1-01", "eth0-wan-lot3", "ipsec", "Démarcation EUCCS Lot 3 <-> SecGW Lot 1 (§4.6)"),
    ]
    for a_eq, a_if, b_eq, b_if, ltype, desc in links_spec:
        a_id = eq_by_name.get(a_eq)
        b_id = eq_by_name.get(b_eq)
        if not a_id or not b_id or tuple(sorted([a_id, b_id])) in existing_link_pairs:
            continue
        payload = {"equipment_a_id": a_id, "equipment_b_id": b_id, "link_type": ltype, "description": desc}
        if (a_eq, a_if) in iface_ids:
            payload["interface_a_id"] = iface_ids[(a_eq, a_if)]
        if (b_eq, b_if) in iface_ids:
            payload["interface_b_id"] = iface_ids[(b_eq, b_if)]
        req("POST", "/topology/links", payload)

    _, existing_dem = req("GET", "/realizations/demarcations")
    dem_names = {d.get("name") for d in (existing_dem or []) if isinstance(d, dict)}
    if "MMR-Meet-Me-Room-Lot1" not in dem_names:
        req("POST", "/realizations/demarcations", {
            "name": "MMR-Meet-Me-Room-Lot1",
            "architecture_ref": "item:org-lot3-mno",
            "local_asn": 65101,
            "remote_asn": 65303,
            "interconnect_prefix": "100.64.14.0/30",
            "edge_filtering": "IPsec-ESP-IKEv2 + DEA-S6a-Topology-Hiding",
        })

    _, kinds = req("GET", "/realizations/security-profiles/kinds")
    profile_kind = kinds[0] if isinstance(kinds, list) and kinds else "ipsec"
    _, existing_sp = req("GET", "/realizations/security-profiles")
    sp_names = {p.get("name") for p in (existing_sp or []) if isinstance(p, dict)}
    if "tun-ipsec-esp-lot3-secgw1" not in sp_names:
        req("POST", "/realizations/security-profiles", {
            "name": "tun-ipsec-esp-lot3-secgw1",
            "kind": profile_kind,
            "parameters": {"protocol": "IPsec-ESP-IKEv2", "cipher": "AES-256-GCM", "pfs": "DH-20-ECP384", "dpd_sec": 10},
            "description": "Profil cryptographique Lot 3 <-> SecGW Lot 1 (REQ-Lot1-1343)",
        })

    _, existing_flows = req("GET", "/flows")
    flow_apps = {f.get("application") for f in (existing_flows or []) if isinstance(f, dict)}
    flows_spec = [
        ("172.16.30.10", "100.64.14.2", "3868", "sctp", "Diameter S6a (Lot 3 MME -> SecGW)", "signalling", "critique", "RTO < 5s"),
        ("100.64.14.2", "10.30.14.10", "3868", "sctp", "Diameter S6a (SecGW -> DEA Médiation)", "signalling", "critique", "RTO < 5s"),
        ("10.30.14.10", "10.40.10.20", "3868", "sctp", "Diameter S6a (DEA -> HSS Cœur)", "signalling", "critique", "99.999%"),
        ("172.16.30.10", "100.64.14.2", "4500", "udp", "Tunnel IPsec IKEv2/ESP (Lot 3)", "control", "critique", "AES-256-GCM"),
        ("172.16.40.10", "100.64.14.2", "38412", "sctp", "Signalisation RAN Lot 2 (NGAP N2)", "control", "haute", "99.99%"),
        ("172.16.40.10", "10.40.10.30", "2152", "udp", "Plan Usager RAN Lot 2 (GTP-U N3)", "user", "haute", "DPDK/SR-IOV"),
        ("10.20.0.10", "10.20.0.50", "9090", "tcp", "Télémétrie NOC (probe-noc-s6a-lot3)", "management", "moyenne", "REQ-Lot1-1274"),
        ("10.20.0.10", "10.20.0.60", "6514", "tcp", "Collecte Logs SIEM/SOC (Syslog TLS)", "management", "haute", "NIS2 Art.21"),
        ("10.40.10.40", "10.40.10.20", "3306", "tcp", "Réplication UDR Synchrone (RCE <-> RCS)", "signalling", "critique", "RPO = 0 / RTT < 0.8ms"),
        ("10.20.30.10", "10.40.10.40", "319", "udp", "Synchronisation PTP G.8275.1 (Holdover 30j)", "control", "critique", "Dérive < 1us"),
        ("10.20.0.51", "10.20.0.50", "830", "tcp", "Médiation FCAPS EMS (3GPP TS 28.532)", "management", "haute", "NETCONF/TLS"),
        ("10.40.50.10", "10.40.50.11", "443", "tcp", "Provisioning eSIM SM-DP+ <-> HSM 4-Yeux", "control", "critique", "GSMA SGP.22 / FIPS 140-3 L3"),
        ("100.64.14.6", "100.64.14.2", "443", "tcp", "Démarcation EUCCS Lot 3 <-> SecGW Lot 1", "signalling", "haute", "REQ-Lot1-1343"),
    ]
    created_flows = 0
    for src, dst, port, proto, app, plane, crit, sla in flows_spec:
        if app in flow_apps:
            continue
        status, res = req("POST", "/flows", {
            "src_ip": src,
            "dst_ip": dst,
            "port": port,
            "protocol": proto,
            "application": app,
            "plane": plane,
            "criticality": crit,
            "sla": sla,
            "justification": f"Flux PPDR Demolulu Lot 1/Lot 3 — {app}",
            "analyst": "lead-architect",
        })
        if status in (200, 201):
            created_flows += 1
        else:
            print(f"⚠️ [seed-ipfm-ppdr] POST /flows ({app}) -> {status}: {res}")

    print(f"✅ [seed-ipfm-ppdr] Topologie, démarcation, profil crypto et {created_flows} flux PPDR injectés dans IPFM.")


if __name__ == "__main__":
    main()
