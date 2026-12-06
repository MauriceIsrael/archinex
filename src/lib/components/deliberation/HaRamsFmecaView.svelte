<script lang="ts">
	import type { HaRamsReport } from '$lib/domain/edp/haRamsFmeca';
	import { ShieldCheck, AlertTriangle, Activity, Server, Network, Database, Layers } from 'lucide-svelte';

	let {
		report = null,
		compact = false
	}: {
		report: HaRamsReport | null;
		compact?: boolean;
	} = $props();
</script>

<div
	class="rounded-xl border bg-card p-5 shadow-xs space-y-4"
	data-testid="ha-rams-fmeca-view"
>
	<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-3">
		<div class="space-y-1">
			<div class="flex items-center gap-2">
				<Activity class="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
				<h3 class="text-sm font-bold text-foreground">
					Analyse RAMS / FMECA (AMDEC) & Haute Disponibilité Multi-Couches
				</h3>
			</div>
			<p class="text-xs text-muted-foreground">
				Évaluation déterministe des modes de défaillance (HW, Réseau/LB, Middleware, Software), détection des SPOF et disponibilité composite.
			</p>
		</div>

		{#if report}
			<div class="flex items-center gap-2 flex-wrap shrink-0">
				<span
					data-testid="ha-rams-availability-badge"
					class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-bold {report.sla_met
						? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
						: 'border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-200'}"
				>
					{#if report.sla_met}
						<ShieldCheck class="h-3.5 w-3.5" />
					{:else}
						<AlertTriangle class="h-3.5 w-3.5" />
					{/if}
					<span>{report.estimated_availability_percent}% (SLA {report.sla_target_percent}%)</span>
				</span>
				<span
					data-testid="ha-rams-spof-badge"
					class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-semibold {report.spof_count === 0
						? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
						: 'border-rose-500/40 bg-rose-500/15 text-rose-800 dark:text-rose-200'}"
				>
					{report.spof_count === 0 ? '0 SPOF détecté' : `${report.spof_count} SPOF critique(s)`}
				</span>
			</div>
		{/if}
	</div>

	{#if !report}
		<div class="rounded-lg border border-dashed p-5 text-center text-xs text-muted-foreground">
			Lancez une hydratation ou sélectionnez un profil Twin pour générer la matrice FMECA.
		</div>
	{:else}
		<!-- Synthèse des 4 couches -->
		<div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
			<div class="rounded-lg border bg-muted/20 p-3 space-y-1.5">
				<div class="flex items-center gap-1.5 font-bold text-foreground">
					<Server class="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
					<span>Couche HW</span>
				</div>
				<div class="text-[11px] text-muted-foreground space-y-0.5">
					<div>Alim 2N : <strong>{report.topology.local_redundancy.dual_psu ? 'Oui' : 'Non'}</strong> · LACP : <strong>{report.topology.local_redundancy.dual_nic_lacp ? 'Oui' : 'Non'}</strong></div>
					<div>Hot-Spares / DC : <strong>{report.topology.local_redundancy.hot_spares_per_dc}</strong></div>
				</div>
			</div>

			<div class="rounded-lg border bg-muted/20 p-3 space-y-1.5">
				<div class="flex items-center gap-1.5 font-bold text-foreground">
					<Network class="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
					<span>Couche Réseau & LB</span>
				</div>
				<div class="text-[11px] text-muted-foreground space-y-0.5">
					<div>ToR pair : <strong>{report.topology.local_redundancy.tor_pair ? 'Oui' : 'Non'}</strong> · FW HA : <strong>{report.topology.local_redundancy.firewall_ha_pair ? 'Oui' : 'Non'}</strong></div>
					<div>HAProxy : <strong>{report.topology.local_redundancy.haproxy_local_lb ? 'Oui' : 'Non'}</strong> · GLB : <strong>{report.topology.geo_redundancy.glb_enabled ? report.topology.geo_redundancy.glb_protocol : 'Non'}</strong></div>
				</div>
			</div>

			<div class="rounded-lg border bg-muted/20 p-3 space-y-1.5">
				<div class="flex items-center gap-1.5 font-bold text-foreground">
					<Database class="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
					<span>Couche Middleware</span>
				</div>
				<div class="text-[11px] text-muted-foreground space-y-0.5">
					<div>Géo-mode : <strong class="font-mono">{report.topology.geo_redundancy.mode}</strong></div>
					<div>RF stockage : <strong>{report.topology.middleware_quorum.storage_replication_factor}</strong> · Témoin : <strong>{report.topology.geo_redundancy.witness_present ? 'Oui' : 'Non'}</strong></div>
				</div>
			</div>

			<div class="rounded-lg border bg-muted/20 p-3 space-y-1.5">
				<div class="flex items-center gap-1.5 font-bold text-foreground">
					<Layers class="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
					<span>Couche Software</span>
				</div>
				<div class="text-[11px] text-muted-foreground space-y-0.5">
					<div>PDB : <strong>{report.topology.software_resilience.pod_disruption_budget ? 'Actif' : 'Non'}</strong></div>
					<div>Anti-affinité inter-DC : <strong>{report.topology.software_resilience.inter_dc_topology_spread ? 'Oui' : 'Non'}</strong></div>
				</div>
			</div>
		</div>

		{#if !compact}
			<!-- Matrice FMECA complète -->
			<div class="overflow-x-auto rounded-lg border">
				<table class="w-full text-left border-collapse text-xs">
					<thead>
						<tr class="bg-muted/50 border-b text-[11px] uppercase tracking-wider text-muted-foreground">
							<th class="py-2 px-3">ID</th>
							<th class="py-2 px-3">Couche</th>
							<th class="py-2 px-3">Mode de défaillance</th>
							<th class="py-2 px-3">Effet & Mitigation</th>
							<th class="py-2 px-2 text-center" title="Sévérité × Occurrence × Détectabilité">RPN</th>
							<th class="py-2 px-3 text-right">Statut</th>
						</tr>
					</thead>
					<tbody class="divide-y">
						{#each report.fmeca_matrix as mode (mode.id)}
							<tr class={mode.is_spof ? 'bg-rose-500/5' : 'hover:bg-muted/20'}>
								<td class="py-2 px-3 font-mono text-[11px] font-semibold whitespace-nowrap">{mode.id}</td>
								<td class="py-2 px-3">
									<span class="px-1.5 py-0.5 rounded bg-muted text-[10px] font-mono font-semibold">
										{mode.layer}
									</span>
								</td>
								<td class="py-2 px-3 font-medium text-foreground">{mode.failure_mode}</td>
								<td class="py-2 px-3 text-[11px] text-muted-foreground">
									<div>{mode.effect}</div>
									<div class="text-[10px] opacity-80">Mitigation : {mode.mitigation}</div>
								</td>
								<td class="py-2 px-2 text-center font-mono font-bold {mode.rpn >= 60 ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'}">
									{mode.rpn}
								</td>
								<td class="py-2 px-3 text-right whitespace-nowrap">
									{#if mode.status === 'mitigated'}
										<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
											✓ Mitigated
										</span>
									{:else}
										<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
											⚠ SPOF Risk
										</span>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	{/if}
</div>
