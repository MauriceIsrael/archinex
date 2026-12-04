#!/usr/bin/env python3
"""
Seed script for Nautobot 3.x - Archinex Telco-Cloud Environment
Idempotent creation of inventory required by EDP & Sylva CAPI:
- Location / Site: pop-valmondois
- Role: telco-baremetal-worker
- Device: srv-telco-bm-01 (Status: Planned)
- Interface: bmc (Type: other / 1000base-t)
- Prefix: 192.0.2.0/24
- IP: 192.0.2.10/24 (RFC 5737 TEST-NET-1) assigned to bmc interface
"""

import os
import sys

# Initialisation Django pour exécution autonome
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "nautobot.core.settings")
try:
    import django
    django.setup()
except Exception as e:
    print(f"[ERROR] Failed to initialize Django: {e}")
    sys.exit(1)

from django.contrib.contenttypes.models import ContentType
from nautobot.dcim.models import Device, DeviceType, Interface, Location, LocationType, Manufacturer
from nautobot.extras.models import Role, Status
from nautobot.ipam.models import IPAddress, Namespace, Prefix

def seed():
    print(">>> [ARCHINEX-SEED] Seeding Nautobot 3.x Telco Inventory...")

    # 1. Location Type & Location (pop-valmondois)
    loc_type, _ = LocationType.objects.get_or_create(
        name="Site",
        defaults={"description": "Standard Telco POP Location"}
    )
    for app_label, model_name in [
        ("dcim", "device"),
        ("dcim", "rack"),
        ("circuits", "circuittermination"),
        ("ipam", "vlan"),
        ("ipam", "prefix"),
    ]:
        ct = ContentType.objects.filter(app_label=app_label, model=model_name).first()
        if ct and not loc_type.content_types.filter(pk=ct.pk).exists():
            loc_type.content_types.add(ct)

    status_active = Status.objects.get(name="Active")
    status_planned = Status.objects.get(name="Planned")
    for app_label, model_name in [
        ("dcim", "device"),
        ("dcim", "interface"),
        ("circuits", "circuit"),
        ("ipam", "vlan"),
        ("ipam", "prefix"),
        ("ipam", "ipaddress"),
        ("vpn", "vpntunnel"),
    ]:
        ct = ContentType.objects.filter(app_label=app_label, model=model_name).first()
        if ct and not status_planned.content_types.filter(pk=ct.pk).exists():
            status_planned.content_types.add(ct)

    location, created = Location.objects.get_or_create(
        name="pop-valmondois",
        defaults={
            "location_type": loc_type,
            "status": status_active,
            "description": "Telco Edge Point of Presence - Valmondois",
        }
    )
    print(f"  * Location 'pop-valmondois': {'created' if created else 'already exists'}")

    # 2. Manufacturer & DeviceType
    mfr, _ = Manufacturer.objects.get_or_create(
        name="Dell",
        defaults={"description": "Dell Technologies"}
    )
    dev_type, _ = DeviceType.objects.get_or_create(
        manufacturer=mfr,
        model="PowerEdge R750",
        defaults={"part_number": "R750-TELCO-SPEC"}
    )
    print("  * Manufacturer Dell & DeviceType PowerEdge R750 verified")

    # 3. Role: telco-baremetal-worker
    device_ct = ContentType.objects.get_for_model(Device)
    role, created = Role.objects.get_or_create(
        name="telco-baremetal-worker",
        defaults={"description": "BareMetal worker node for Telco Cloud CAPI / Sylva"}
    )
    if not role.content_types.filter(pk=device_ct.pk).exists():
        role.content_types.add(device_ct)
    print(f"  * Role 'telco-baremetal-worker': {'created' if created else 'already exists'}")

    # 4. Device: srv-telco-bm-01
    device, created = Device.objects.get_or_create(
        name="srv-telco-bm-01",
        defaults={
            "device_type": dev_type,
            "role": role,
            "location": location,
            "status": status_planned,
            "comments": "Telco Baremetal Host planned for Sylva User-Plane CAPI cluster"
        }
    )
    device.status = status_planned
    device.role = role
    device.location = location
    device.save()
    print(f"  * Device 'srv-telco-bm-01' (status=Planned): {'created' if created else 'updated'}")

    # 5. Interface: bmc
    iface, created = Interface.objects.get_or_create(
        device=device,
        name="bmc",
        defaults={
            "type": "other",
            "mgmt_only": True,
            "status": status_active,
            "description": "Baseboard Management Controller (Redfish / iDRAC)"
        }
    )
    print(f"  * Interface 'bmc' on srv-telco-bm-01: {'created' if created else 'already exists'}")

    # 6. Prefix & IP Address: 192.0.2.10/24 (RFC 5737)
    namespace = Namespace.objects.filter(name="Global").first() or Namespace.objects.first()
    if namespace is None:
        namespace, _ = Namespace.objects.get_or_create(name="Global")
    prefix = Prefix.objects.filter(prefix="192.0.2.0/24", namespace=namespace).first()
    if prefix is None:
        prefix = Prefix.objects.create(
            prefix="192.0.2.0/24",
            status=status_active,
            namespace=namespace,
            description="RFC 5737 TEST-NET-1 for Telco Edge"
        )
    ip_addr = IPAddress.objects.filter(address="192.0.2.10/24", parent=prefix).first()
    created = ip_addr is None
    if ip_addr is None:
        ip_addr = IPAddress.objects.create(
            address="192.0.2.10/24",
            status=status_active,
            parent=prefix,
            description="OOB Management BMC IP for srv-telco-bm-01"
        )
    iface.ip_addresses.add(ip_addr)
    print(f"  * IPAddress 192.0.2.10/24 assigned to 'bmc': {'created' if created else 'attached'}")

    print(">>> [ARCHINEX-SEED] Nautobot seeding completed successfully.")


def ensure_archinex_custom_fields_and_connector_rbac():
    """Idempotently register Archinex trace/write-back CustomFields and least-privilege connector RBAC (#399)."""
    from django.contrib.auth import get_user_model
    from django.contrib.auth.models import Group
    from nautobot.extras.models import CustomField

    try:
        from nautobot.users.models import ObjectPermission, Token
    except Exception:  # pragma: no cover - fallback for Nautobot 2.x/3.x packaging differences
        ObjectPermission = None
        Token = None

    target_app_models = [
        ("tenancy", "tenant"),
        ("dcim", "device"),
        ("ipam", "prefix"),
        ("ipam", "vlan"),
        ("ipam", "ipaddress"),
    ]
    target_cts = [
        ContentType.objects.get(app_label=app_label, model=model_name)
        for app_label, model_name in target_app_models
    ]

    custom_field_specs = [
        ("archinex_project", "Archinex : projet", "text"),
        ("archinex_subject_id", "Archinex : sujet", "text"),
        ("archinex_decision_id", "Archinex : décision", "text"),
        ("archinex_decision_revision", "Archinex : révision de la décision", "integer"),
        ("archinex_clause_refs", "Archinex : clauses", "text"),
        ("archinex_intent_hash", "Archinex : empreinte d'intention", "text"),
        ("realized_status", "Archinex : statut réalisé", "text"),
        ("realized_at", "Archinex : horodatage réalisé", "text"),
        ("realized_revision", "Archinex : révision réalisée", "text"),
        ("realized_by", "Archinex : connecteur réalisateur", "text"),
        ("evidence_ref", "Archinex : preuve d'exécution", "text"),
    ]

    for key, label, field_type in custom_field_specs:
        cf, _ = CustomField.objects.get_or_create(
            key=key,
            defaults={"label": label, "type": field_type, "required": False},
        )
        for ct in target_cts:
            if not cf.content_types.filter(pk=ct.pk).exists():
                cf.content_types.add(ct)
    print(f"  * Registered {len(custom_field_specs)} Archinex trace & write-back CustomFields")

    connectors_group, _ = Group.objects.get_or_create(name="archinex-connectors")

    if ObjectPermission is not None:
        rw_perm, _ = ObjectPermission.objects.get_or_create(
            name="archinex-connectors-realization-write",
            defaults={
                "description": "Least-privilege view/change on minimal slice for write-back (#399)",
                "actions": ["view", "change"],
                "enabled": True,
            },
        )
        rw_perm.actions = ["view", "change"]
        rw_perm.enabled = True
        rw_perm.save()
        for ct in target_cts:
            if not rw_perm.object_types.filter(pk=ct.pk).exists():
                rw_perm.object_types.add(ct)
        rw_perm.groups.add(connectors_group)

        ro_app_models = [
            ("extras", "status"),
            ("extras", "customfield"),
            ("extras", "tag"),
            ("ipam", "namespace"),
            ("ipam", "vrf"),
            ("dcim", "location"),
            ("dcim", "interface"),
        ]
        ro_cts = []
        for app_label, model_name in ro_app_models:
            try:
                ro_cts.append(ContentType.objects.get(app_label=app_label, model=model_name))
            except ContentType.DoesNotExist:
                pass
        ro_perm, _ = ObjectPermission.objects.get_or_create(
            name="archinex-connectors-reference-read",
            defaults={
                "description": "Read-only reference lookup for Archinex connectors (#399)",
                "actions": ["view"],
                "enabled": True,
            },
        )
        ro_perm.actions = ["view"]
        ro_perm.enabled = True
        ro_perm.save()
        for ct in ro_cts:
            if not ro_perm.object_types.filter(pk=ct.pk).exists():
                ro_perm.object_types.add(ct)
        ro_perm.groups.add(connectors_group)

    User = get_user_model()
    connector_accounts = [
        (
            "connector-gitops-forge",
            os.environ.get(
                "NAUTOBOT_TOKEN_GITOPS_FORGE_CONNECTOR",
                "1111111111111111111111111111111111111111",
            ),
        ),
        (
            "connector-sylva-gitops",
            os.environ.get(
                "NAUTOBOT_TOKEN_SYLVA_GITOPS_CONNECTOR",
                "2222222222222222222222222222222222222222",
            ),
        ),
    ]
    for username, token_key in connector_accounts:
        user, _ = User.objects.get_or_create(
            username=username,
            defaults={"is_active": True, "is_staff": False, "is_superuser": False},
        )
        if user.is_superuser or user.is_staff:
            user.is_superuser = False
            user.is_staff = False
            user.save(update_fields=["is_superuser", "is_staff"])
        user.groups.add(connectors_group)
        if Token is not None and token_key:
            Token.objects.get_or_create(
                user=user,
                key=token_key,
                defaults={"write_enabled": True, "description": f"Least-privilege token for {username}"},
            )
    print("  * Seeded archinex-connectors least-privilege RBAC group and connector tokens")


if __name__ == "__main__":
    seed()
    ensure_archinex_custom_fields_and_connector_rbac()
