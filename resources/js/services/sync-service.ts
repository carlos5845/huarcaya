import { db, type LocalOfflineSale, type LocalOfflinePurchase, type SyncQueueItem } from '@/lib/db';
import { normalizeSearch } from '@/lib/utils';

export interface CatalogDownloadResult {
    productsCount: number;
    customersCount: number;
    paymentMethodsCount: number;
    branch?: { id: number; name: string; code?: string };
}

export interface SyncBatchResult {
    syncedCount: number;
    failedCount: number;
    results: Array<{
        uuid: string;
        status: 'SUCCESS' | 'CONFLICT' | 'FAILED';
        server_id?: number;
        sale_number?: string;
        purchase_number?: string;
        message?: string;
    }>;
}

// In-memory lock to prevent concurrent batch syncs or premature SYNCING resets
let isSyncInFlight = false;
let lastServerReachable = true;
let hasWarmedUpOfflinePages = false;
let currentInertiaVersion = '';

export function setInertiaVersion(version?: string | null): void {
    if (version) {
        currentInertiaVersion = version;
    }
}

function resolveInertiaVersion(explicitVersion?: string | null): string {
    if (explicitVersion) {
        currentInertiaVersion = explicitVersion;
        return explicitVersion;
    }
    if (currentInertiaVersion) {
        return currentInertiaVersion;
    }
    if (typeof document === 'undefined') return '';

    // Inertia v3 stores initial page payload in <script data-page="app" type="application/json">
    try {
        const scriptEl = document.querySelector('script[data-page]');
        if (scriptEl?.textContent) {
            const parsed = JSON.parse(scriptEl.textContent);
            if (parsed?.version) {
                currentInertiaVersion = parsed.version;
                return parsed.version;
            }
        }
    } catch {
        // ignore
    }

    // Legacy Inertia v1/v2 fallback: #app[data-page]
    try {
        const appEl = document.getElementById('app');
        const pageAttr = appEl?.getAttribute('data-page');
        if (pageAttr) {
            const parsed = JSON.parse(pageAttr);
            if (parsed?.version) {
                currentInertiaVersion = parsed.version;
                return parsed.version;
            }
        }
    } catch {
        // ignore
    }

    return '';
}

export function isSyncActive(): boolean {
    return isSyncInFlight;
}

export function getLastConnectivityStatus(): boolean {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return false;
    }
    return lastServerReachable;
}

/**
 * Broadcasts real connectivity changes instantly across the app (badge, forms, notifications).
 */
export function notifyConnectivityChange(online: boolean): void {
    const changed = lastServerReachable !== online;
    lastServerReachable = online;
    if (changed && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('simaq:connectivity-change', { detail: { online } }));
    }
}

/**
 * Helper to extract the XSRF token from document cookies.
 */
function getCsrfToken(): string {
    if (typeof document === 'undefined') return '';
    const match = document.cookie.match(new RegExp('(^|;\\s*)XSRF-TOKEN=([^;]*)'));
    return match ? decodeURIComponent(match[2]) : '';
}

/**
 * Lightweight real-connectivity check against the server (/up) with short timeout.
 * Prevents false positives when WiFi is connected to a router without internet access.
 */
export async function checkServerConnectivity(timeoutMs = 3500): Promise<boolean> {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
        notifyConnectivityChange(false);
        return false;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const res = await fetch('/up', {
            method: 'GET',
            cache: 'no-store',
            credentials: 'same-origin',
            signal: controller.signal,
        });
        notifyConnectivityChange(res.ok);
        return res.ok;
    } catch {
        notifyConnectivityChange(false);
        return false;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Silently pre-warms:
 * 1. Vite build JS/CSS chunks via Service Worker (/build/manifest.json)
 * 2. HTML shell (/dashboard) into PAGES_CACHE so F5 works offline
 * 3. All main Inertia module pages into INERTIA_CACHE so clicking sidebar links works offline
 */
export async function warmupOfflinePages(explicitVersion?: string | null): Promise<void> {
    if (hasWarmedUpOfflinePages || typeof window === 'undefined' || !navigator.onLine) {
        return;
    }

    const inertiaVersion = resolveInertiaVersion(explicitVersion);
    if (!inertiaVersion) {
        // Wait until Inertia page version is known to avoid 409 Conflict responses
        return;
    }

    hasWarmedUpOfflinePages = true;
    const hasCacheApi = typeof caches !== 'undefined';

    // 0. Kick off SW precaching of 100% of /build/assets/* immediately in parallel
    if (navigator.onLine && 'serviceWorker' in navigator) {
        navigator.serviceWorker.ready
            .then((reg) => {
                reg.active?.postMessage({ type: 'WARMUP_BUILD_ASSETS' });
            })
            .catch(() => {});
    }

    // 1. Warm up Inertia JSON payloads and write directly to simaq-inertia-v6
    // Writing directly via window.caches works even if the user did Ctrl+Shift+R (bypassing SW controller)
    const routesToWarmup = [
        '/dashboard',
        '/sales',
        '/sales/create',
        '/purchases',
        '/purchases/create',
        '/quotations',
        '/quotations/create',
        '/services',
        '/receivables',
        '/customer-returns',
        '/customer-returns/create',
        '/customers',
        '/suppliers',
        '/transfers',
        '/transfers/create',
        '/closings',
        '/closings/create',
        '/inventory',
        '/inventory/adjustments',
        '/inventory/adjustments/create',
        '/products',
        '/products/create',
        '/kardex',
        '/catalog/import',
        '/catalog/brands',
        '/catalog/categories',
        '/catalog/units',
        '/reports',
        '/alerts',
        '/company',
        '/users',
        '/branches',
        '/conflicts',
    ];

    const headers: Record<string, string> = {
        'X-Inertia': 'true',
        'X-Inertia-Version': inertiaVersion,
        'X-Requested-With': 'XMLHttpRequest',
        'Accept': 'text/html, application/xhtml+xml',
    };

    const inertiaCache = hasCacheApi ? await caches.open('simaq-inertia-v6').catch(() => null) : null;
    const batchSize = 4;

    for (let i = 0; i < routesToWarmup.length; i += batchSize) {
        if (!navigator.onLine || !lastServerReachable) break;
        const batch = routesToWarmup.slice(i, i + batchSize);
        await Promise.allSettled(
            batch.map(async (route) => {
                const res = await fetch(route, {
                    method: 'GET',
                    headers,
                    credentials: 'same-origin',
                });
                if (res.ok && inertiaCache) {
                    await inertiaCache.put(route, res.clone());
                }
            })
        );
    }

    // 2. Warm up full HTML shell for /dashboard into simaq-pages-v6 (so F5 offline works cleanly)
    if (navigator.onLine && lastServerReachable) {
        try {
            const pagesCache = hasCacheApi ? await caches.open('simaq-pages-v6').catch(() => null) : null;
            const res = await fetch('/dashboard', {
                method: 'GET',
                headers: { Accept: 'text/html' },
                credentials: 'same-origin',
            });
            if (res.ok && pagesCache && !res.url.includes('/login')) {
                await pagesCache.put('/dashboard', res.clone());
            }
        } catch {
            // ignore
        }
    }
}

/**
 * Refreshes the XSRF-TOKEN cookie and checks whether the user's session is still valid.
 */
export async function refreshCsrfSession(): Promise<'ok' | 'unauthenticated' | 'offline'> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    try {
        const res = await fetch('/api/v1/sync/ping', {
            method: 'GET',
            cache: 'no-store',
            headers: {
                'Accept': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
            },
            credentials: 'same-origin',
            signal: controller.signal,
        });

        if (res.status === 401 || res.status === 403 || res.redirected) {
            return 'unauthenticated';
        }

        return res.ok ? 'ok' : 'offline';
    } catch {
        return 'offline';
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Downloads full catalog and branch inventory to store in IndexedDB.
 * Preserves unsynced offline customers and adjusts local stock for pending offline sales/purchases.
 */
export async function downloadCatalog(branchId?: number): Promise<CatalogDownloadResult> {
    const url = branchId ? `/api/v1/sync/catalog?branch_id=${branchId}` : '/api/v1/sync/catalog';
    const response = await fetch(url, {
        headers: {
            'Accept': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'same-origin',
    });

    if (!response.ok) {
        throw new Error(`Error descargando catálogo (${response.status}): ${response.statusText}`);
    }

    const data = await response.json();

    // Store in IndexedDB while preserving pending offline state
    await db.transaction(
        'rw',
        [
            db.products,
            db.customers,
            db.suppliers,
            db.brands,
            db.categories,
            db.units,
            db.branches,
            db.company,
            db.paymentMethods,
            db.receivables,
            db.recentSales,
            db.recentPurchases,
            db.recentQuotations,
            db.recentTransfers,
            db.serviceCatalogs,
            db.offlineSales,
            db.offlinePurchases,
        ],
        async () => {
            if (data.products && Array.isArray(data.products)) {
                // Compute stock delta from still-pending offline sales & purchases so we don't show phantom stock
                const pendingSales = await db.offlineSales
                    .filter(s => (s.sync_status === 'PENDING' || s.sync_status === 'SYNCING') && s.action !== 'DRAFT')
                    .toArray();
                const pendingPurchases = await db.offlinePurchases
                    .filter(p => (p.sync_status === 'PENDING' || p.sync_status === 'SYNCING') && p.action === 'CONFIRM')
                    .toArray();

                const stockDeltaByProduct = new Map<number, number>();
                for (const sale of pendingSales) {
                    for (const line of sale.lines) {
                        stockDeltaByProduct.set(line.product_id, (stockDeltaByProduct.get(line.product_id) || 0) - Number(line.quantity || 0));
                    }
                }
                for (const purchase of pendingPurchases) {
                    for (const line of purchase.lines) {
                        stockDeltaByProduct.set(line.product_id, (stockDeltaByProduct.get(line.product_id) || 0) + Number(line.quantity || 0));
                    }
                }

                await db.products.clear();
                await db.products.bulkPut(data.products.map((p: any) => {
                    const delta = stockDeltaByProduct.get(p.id) || 0;
                    return {
                        ...p,
                        local_stock: Math.max(0, Number(p.local_stock || 0) + delta),
                        branch_id: data.branch?.id ?? 0,
                    };
                }));
            }

            if (data.customers && Array.isArray(data.customers)) {
                // Preserve unsynced offline-created customers
                const offlineCustomers = await db.customers.filter(c => Boolean(c.is_offline)).toArray();
                const serverDocNumbers = new Set(data.customers.map((c: any) => c.document_number).filter(Boolean));
                const serverUuids = new Set(data.customers.map((c: any) => c.uuid).filter(Boolean));

                const stillUnsyncedOfflineCustomers = offlineCustomers.filter(
                    c => !serverUuids.has(c.uuid) && (!c.document_number || !serverDocNumbers.has(c.document_number))
                );

                await db.customers.clear();
                await db.customers.bulkPut([...data.customers, ...stillUnsyncedOfflineCustomers]);
            }

            if (data.suppliers && Array.isArray(data.suppliers)) {
                const offlineSuppliers = await db.suppliers.filter(s => Boolean(s.is_offline)).toArray();
                const serverDocNumbers = new Set(data.suppliers.map((s: any) => s.document_number).filter(Boolean));
                const serverUuids = new Set(data.suppliers.map((s: any) => s.uuid).filter(Boolean));

                const stillUnsyncedOfflineSuppliers = offlineSuppliers.filter(
                    s => !serverUuids.has(s.uuid) && (!s.document_number || !serverDocNumbers.has(s.document_number))
                );

                await db.suppliers.clear();
                await db.suppliers.bulkPut([...data.suppliers, ...stillUnsyncedOfflineSuppliers]);
            }

            if (data.brands && Array.isArray(data.brands)) {
                await db.brands.clear();
                await db.brands.bulkPut(data.brands);
            }

            if (data.categories && Array.isArray(data.categories)) {
                await db.categories.clear();
                await db.categories.bulkPut(data.categories);
            }

            if (data.units && Array.isArray(data.units)) {
                await db.units.clear();
                await db.units.bulkPut(data.units);
            }

            if (data.branches && Array.isArray(data.branches)) {
                await db.branches.clear();
                await db.branches.bulkPut(data.branches);
            }

            if (data.company && typeof data.company === 'object') {
                await db.company.clear();
                await db.company.put(data.company);
            }

            if (data.payment_methods && Array.isArray(data.payment_methods)) {
                await db.paymentMethods.clear();
                await db.paymentMethods.bulkPut(data.payment_methods);
            }

            if (data.receivables && Array.isArray(data.receivables)) {
                await db.receivables.clear();
                await db.receivables.bulkPut(data.receivables);
            }

            if (data.recent_sales && Array.isArray(data.recent_sales)) {
                await db.recentSales.clear();
                await db.recentSales.bulkPut(data.recent_sales);
            }

            if (data.recent_purchases && Array.isArray(data.recent_purchases)) {
                await db.recentPurchases.clear();
                await db.recentPurchases.bulkPut(data.recent_purchases);
            }

            if (data.recent_quotations && Array.isArray(data.recent_quotations)) {
                await db.recentQuotations.clear();
                await db.recentQuotations.bulkPut(data.recent_quotations);
            }

            if (data.recent_transfers && Array.isArray(data.recent_transfers)) {
                await db.recentTransfers.clear();
                await db.recentTransfers.bulkPut(data.recent_transfers);
            }

            if (data.service_catalogs && Array.isArray(data.service_catalogs)) {
                await db.serviceCatalogs.clear();
                await db.serviceCatalogs.bulkPut(data.service_catalogs);
            }
        }
    );

    return {
        productsCount: data.products?.length ?? 0,
        customersCount: data.customers?.length ?? 0,
        paymentMethodsCount: data.payment_methods?.length ?? 0,
        branch: data.branch,
    };
}

/**
 * Enqueue an offline sale into Dexie and prepare it for background synchronization.
 */
export async function enqueueOfflineSale(payload: {
    customer_id: number | string;
    customer_uuid?: string;
    customer_name: string;
    sale_type: string;
    payment_type: 'CASH' | 'CREDIT';
    payment_method_id: number | null;
    operation_date: string;
    due_date?: string | null;
    initial_payment_amount?: number;
    notes?: string;
    tax_mode: string;
    currency_code: string;
    exchange_rate: number;
    action?: 'CONFIRM' | 'DRAFT';
    branch_id: number;
    lines: Array<{
        product_id: number;
        product_name: string;
        internal_code?: string;
        quantity: number;
        unit_price: number;
    }>;
}): Promise<{ saleUuid: string; tempSaleNumber: string }> {
    const saleUuid = crypto.randomUUID();
    const syncOpUuid = crypto.randomUUID();
    const tempSaleNumber = `OFFLINE-${Date.now().toString().slice(-6)}`;
    const totalAmount = payload.lines.reduce((acc, line) => acc + (line.quantity * line.unit_price), 0);
    const action = payload.action || 'CONFIRM';

    const offlineSale: LocalOfflineSale = {
        uuid: saleUuid,
        sale_number: tempSaleNumber,
        branch_id: payload.branch_id,
        customer_id: payload.customer_id,
        customer_name: payload.customer_name,
        total_amount: totalAmount,
        operation_date: payload.operation_date,
        payment_type: payload.payment_type,
        payment_status: payload.payment_type === 'CASH' ? 'PAID' : 'UNPAID',
        action: action,
        sync_status: 'PENDING',
        lines: payload.lines.map(l => ({
            product_id: l.product_id,
            product_name: l.product_name,
            quantity: l.quantity,
            unit_price: l.unit_price,
            line_total: l.quantity * l.unit_price,
        })),
        created_at: new Date().toISOString(),
    };

    const syncItem: SyncQueueItem = {
        uuid: syncOpUuid,
        entity_type: 'SALE',
        operation_type: 'CREATE',
        payload: {
            ...payload,
            action,
            uuid: saleUuid,
            temp_sale_number: tempSaleNumber,
        },
        status: 'PENDING',
        retry_count: 0,
        client_timestamp: new Date().toISOString(),
    };

    // Save transactionally in Dexie and deduct local stock if confirmed
    await db.transaction('rw', [db.offlineSales, db.syncQueue, db.products], async () => {
        // Strict stock validation if confirmed
        if (action === 'CONFIRM') {
            for (const line of payload.lines) {
                const product = await db.products.get(line.product_id);
                const currentStock = product?.local_stock ?? 0;
                if (currentStock < line.quantity) {
                    throw new Error(
                        `Stock insuficiente para el producto "${line.product_name}". Stock disponible: ${currentStock}, Solicitado: ${line.quantity}. No es posible emitir la venta.`
                    );
                }
                const newStock = currentStock - line.quantity;
                await db.products.update(line.product_id, { local_stock: newStock });
            }
        }

        await db.offlineSales.add(offlineSale);
        await db.syncQueue.add(syncItem);
    });

    return { saleUuid, tempSaleNumber };
}

/**
 * Enqueue an offline purchase into Dexie and prepare it for background synchronization.
 */
export async function enqueueOfflinePurchase(payload: {
    supplier_id: number | string;
    supplier_name?: string;
    supplier_document_type?: string;
    supplier_document_series?: string;
    supplier_document_number?: string;
    document_date: string;
    notes?: string;
    tax_mode: string;
    currency_code: string;
    exchange_rate: number;
    action?: 'DRAFT' | 'CONFIRM';
    branch_id: number;
    document_file?: {
        name: string;
        type: string;
        size: number;
        base64: string;
    } | null;
    lines: Array<{
        product_id: number;
        product_name: string;
        internal_code?: string;
        quantity: number;
        unit_cost: number;
    }>;
}): Promise<{ purchaseUuid: string; tempPurchaseNumber: string }> {
    const purchaseUuid = crypto.randomUUID();
    const syncOpUuid = crypto.randomUUID();
    const tempPurchaseNumber = `COMPRA-OFFLINE-${Date.now().toString().slice(-6)}`;
    const totalAmount = payload.lines.reduce((acc, line) => acc + (line.quantity * line.unit_cost), 0);
    const action = payload.action || 'CONFIRM';

    const offlinePurchase: LocalOfflinePurchase = {
        uuid: purchaseUuid,
        temp_purchase_number: tempPurchaseNumber,
        branch_id: payload.branch_id,
        supplier_id: payload.supplier_id,
        supplier_name: payload.supplier_name || 'Proveedor Contingencia',
        supplier_document_type: payload.supplier_document_type,
        supplier_document_series: payload.supplier_document_series,
        supplier_document_number: payload.supplier_document_number,
        document_date: payload.document_date,
        total_amount: totalAmount,
        currency_code: payload.currency_code || 'PEN',
        action: action,
        sync_status: 'PENDING',
        document_file: payload.document_file || null,
        lines: payload.lines.map(l => ({
            product_id: l.product_id,
            product_name: l.product_name,
            internal_code: l.internal_code,
            quantity: l.quantity,
            unit_cost: l.unit_cost,
            line_total: l.quantity * l.unit_cost,
        })),
        created_at: new Date().toISOString(),
    };

    const syncItem: SyncQueueItem = {
        uuid: syncOpUuid,
        entity_type: 'PURCHASE',
        operation_type: 'CREATE',
        payload: {
            ...payload,
            action,
            uuid: purchaseUuid,
            temp_purchase_number: tempPurchaseNumber,
            document_file: payload.document_file || null,
        },
        status: 'PENDING',
        retry_count: 0,
        client_timestamp: new Date().toISOString(),
    };

    // Save transactionally in Dexie and increment local stock if confirmed
    await db.transaction('rw', [db.offlinePurchases, db.syncQueue, db.products], async () => {
        await db.offlinePurchases.add(offlinePurchase);
        await db.syncQueue.add(syncItem);

        if (action === 'CONFIRM') {
            for (const line of payload.lines) {
                const product = await db.products.get(line.product_id);
                if (product) {
                    const newStock = (product.local_stock || 0) + line.quantity;
                    await db.products.update(line.product_id, { local_stock: newStock });
                }
            }
        }
    });

    return { purchaseUuid, tempPurchaseNumber };
}

/**
 * Discard an offline sale from Dexie and sync queue.
 * Only restores local stock if the sale was confirmed and was NOT a failed operation.
 */
export async function discardOfflineSale(saleUuid: string): Promise<boolean> {
    const sale = await db.offlineSales.where('uuid').equals(saleUuid).first();
    if (!sale) return false;

    await db.transaction('rw', [db.offlineSales, db.syncQueue, db.products], async () => {
        // Only restore stock in local products if it was confirmed AND it was NOT an invalid/failed sync
        if (sale.action !== 'DRAFT' && sale.sync_status !== 'FAILED') {
            for (const line of sale.lines) {
                const product = await db.products.get(line.product_id);
                if (product) {
                    await db.products.update(line.product_id, {
                        local_stock: (product.local_stock || 0) + line.quantity,
                    });
                }
            }
        }
        // Remove from offlineSales
        await db.offlineSales.where('uuid').equals(saleUuid).delete();
        // Remove from syncQueue
        const queueItems = await db.syncQueue.toArray();
        const itemToDelete = queueItems.find(q => q.payload?.uuid === saleUuid);
        if (itemToDelete?.id) {
            await db.syncQueue.delete(itemToDelete.id);
        }
    });

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('simaq:sync-finished'));
    }

    // Refresh real stock from server in background if online
    if (typeof navigator !== 'undefined' && navigator.onLine) {
        downloadCatalog(sale.branch_id).catch(() => {});
    }

    return true;
}

/**
 * Discard an offline purchase from Dexie and sync queue.
 * Only reverts local stock if the purchase was confirmed and NOT a failed operation.
 */
export async function discardOfflinePurchase(purchaseUuid: string): Promise<boolean> {
    const purchase = await db.offlinePurchases.where('uuid').equals(purchaseUuid).first();
    if (!purchase) return false;

    await db.transaction('rw', [db.offlinePurchases, db.syncQueue, db.products], async () => {
        // Only revert stock if it was confirmed and NOT a failed sync
        if (purchase.action === 'CONFIRM' && purchase.sync_status !== 'FAILED') {
            for (const line of purchase.lines) {
                const product = await db.products.get(line.product_id);
                if (product) {
                    await db.products.update(line.product_id, {
                        local_stock: Math.max(0, (product.local_stock || 0) - line.quantity),
                    });
                }
            }
        }
        // Remove from offlinePurchases
        await db.offlinePurchases.where('uuid').equals(purchaseUuid).delete();
        // Remove from syncQueue
        const queueItems = await db.syncQueue.toArray();
        const itemToDelete = queueItems.find(q => q.payload?.uuid === purchaseUuid);
        if (itemToDelete?.id) {
            await db.syncQueue.delete(itemToDelete.id);
        }
    });

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('simaq:sync-finished'));
    }

    // Refresh real stock from server in background if online
    if (typeof navigator !== 'undefined' && navigator.onLine) {
        downloadCatalog(purchase.branch_id).catch(() => {});
    }

    return true;
}

/**
 * Reconciles offline records with the sync queue to ensure no unsynced sales or purchases are orphaned.
 * Also resets any stale 'SYNCING' items (e.g. from an interrupted session) back to 'PENDING'.
 */
export async function reconcileSyncQueue(): Promise<void> {
    try {
        await db.transaction('rw', [db.syncQueue, db.offlineSales, db.offlinePurchases], async () => {
            // 1. Only reset stale SYNCING items to PENDING when no sync batch is actively in flight
            if (!isSyncInFlight) {
                await db.syncQueue.where('status').equals('SYNCING').modify({ status: 'PENDING' });
            }

            const queueItems = await db.syncQueue.toArray();
            const queueSaleUuids = new Set(
                queueItems.filter(q => q.entity_type === 'SALE' && q.payload?.uuid).map(q => q.payload.uuid)
            );
            const queuePurchaseUuids = new Set(
                queueItems.filter(q => q.entity_type === 'PURCHASE' && q.payload?.uuid).map(q => q.payload.uuid)
            );

            // 2. Reconcile unsynced offline sales
            const unsyncedSales = await db.offlineSales
                .filter(s => s.sync_status !== 'SYNCED' && s.action !== 'DRAFT')
                .toArray();

            for (const sale of unsyncedSales) {
                if (!queueSaleUuids.has(sale.uuid)) {
                    const syncOpUuid = crypto.randomUUID();
                    await db.syncQueue.add({
                        uuid: syncOpUuid,
                        entity_type: 'SALE',
                        operation_type: 'CREATE',
                        payload: {
                            uuid: sale.uuid,
                            branch_id: sale.branch_id,
                            customer_id: sale.customer_id,
                            customer_name: sale.customer_name,
                            operation_date: sale.operation_date,
                            payment_type: sale.payment_type,
                            action: sale.action || 'CONFIRM',
                            temp_sale_number: sale.sale_number,
                            lines: sale.lines.map(l => ({
                                product_id: l.product_id,
                                product_name: l.product_name,
                                quantity: l.quantity,
                                unit_price: l.unit_price,
                            })),
                        },
                        status: 'PENDING',
                        retry_count: 0,
                        client_timestamp: sale.created_at || new Date().toISOString(),
                    });
                }
            }

            // 3. Reconcile unsynced offline purchases
            const unsyncedPurchases = await db.offlinePurchases
                .filter(p => p.sync_status !== 'SYNCED' && p.action === 'CONFIRM')
                .toArray();

            for (const purchase of unsyncedPurchases) {
                if (!queuePurchaseUuids.has(purchase.uuid)) {
                    const syncOpUuid = crypto.randomUUID();
                    await db.syncQueue.add({
                        uuid: syncOpUuid,
                        entity_type: 'PURCHASE',
                        operation_type: 'CREATE',
                        payload: {
                            uuid: purchase.uuid,
                            branch_id: purchase.branch_id,
                            supplier_id: purchase.supplier_id,
                            supplier_name: purchase.supplier_name,
                            supplier_document_type: purchase.supplier_document_type,
                            supplier_document_series: purchase.supplier_document_series,
                            supplier_document_number: purchase.supplier_document_number,
                            document_date: purchase.document_date,
                            tax_mode: 'EXEMPT',
                            currency_code: purchase.currency_code,
                            exchange_rate: 1,
                            action: purchase.action,
                            temp_purchase_number: purchase.temp_purchase_number,
                            document_file: purchase.document_file || null,
                            lines: purchase.lines.map(l => ({
                                product_id: l.product_id,
                                product_name: l.product_name,
                                internal_code: l.internal_code,
                                quantity: l.quantity,
                                unit_cost: l.unit_cost,
                            })),
                        },
                        status: 'PENDING',
                        retry_count: 0,
                        client_timestamp: purchase.created_at || new Date().toISOString(),
                    });
                }
            }
        });
    } catch (err) {
        console.error('Error reconciliando cola de sincronización:', err);
    }
}

/**
 * Retry a specific failed sync operation.
 */
export async function retryQueueOperation(queueId: number): Promise<boolean> {
    const item = await db.syncQueue.get(queueId);
    if (!item) return false;

    await db.syncQueue.update(queueId, {
        status: 'PENDING',
        error_message: undefined,
    });

    if (item.entity_type === 'SALE' && item.payload?.uuid) {
        await db.offlineSales.where('uuid').equals(item.payload.uuid).modify({ sync_status: 'PENDING' });
    } else if (item.entity_type === 'PURCHASE' && item.payload?.uuid) {
        await db.offlinePurchases.where('uuid').equals(item.payload.uuid).modify({ sync_status: 'PENDING' });
    }

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('simaq:sync-finished'));
    }

    return true;
}

/**
 * Discard an operation from the queue and remove from local offline sales/purchases.
 */
export async function discardQueueOperation(queueId: number): Promise<boolean> {
    const item = await db.syncQueue.get(queueId);
    if (!item) return false;

    let res = false;
    if (item.entity_type === 'SALE' && item.payload?.uuid) {
        res = await discardOfflineSale(item.payload.uuid);
    } else if (item.entity_type === 'PURCHASE' && item.payload?.uuid) {
        res = await discardOfflinePurchase(item.payload.uuid);
    } else {
        await db.syncQueue.delete(queueId);
        res = true;
    }

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('simaq:sync-finished'));
    }

    return res;
}

// Recent mutation fingerprint cache to prevent accidental double-clicks when modals stay open
const recentMutationFingerprints = new Map<string, number>();

function fileToBase64(file: File | Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

function base64ToBlob(dataUrl: string, fallbackType = 'application/octet-stream'): Blob {
    const parts = dataUrl.split(',');
    const header = parts[0] || '';
    const base64 = parts[1] || parts[0] || '';
    const mimeMatch = header.match(/data:([^;]+);base64/);
    const mime = mimeMatch ? mimeMatch[1] : fallbackType;
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
}

async function serializeOfflineValue(value: any): Promise<any> {
    if (typeof File !== 'undefined' && value instanceof File) {
        return {
            __offlineFile: true,
            name: value.name,
            type: value.type || 'application/octet-stream',
            size: value.size,
            base64: await fileToBase64(value),
        };
    }
    if (typeof Blob !== 'undefined' && value instanceof Blob) {
        return {
            __offlineFile: true,
            name: 'archivo.bin',
            type: value.type || 'application/octet-stream',
            size: value.size,
            base64: await fileToBase64(value),
        };
    }
    if (typeof FormData !== 'undefined' && value instanceof FormData) {
        const obj: Record<string, any> = {};
        for (const [k, v] of value.entries()) {
            const serialized = await serializeOfflineValue(v);
            if (k in obj) {
                obj[k] = Array.isArray(obj[k]) ? [...obj[k], serialized] : [obj[k], serialized];
            } else {
                obj[k] = serialized;
            }
        }
        return obj;
    }
    if (Array.isArray(value)) {
        return Promise.all(value.map((item) => serializeOfflineValue(item)));
    }
    if (value && typeof value === 'object') {
        const out: Record<string, any> = {};
        for (const [k, v] of Object.entries(value)) {
            if (v !== undefined) {
                out[k] = await serializeOfflineValue(v);
            }
        }
        return out;
    }
    return value;
}

function containsSerializedFile(value: any): boolean {
    if (!value || typeof value !== 'object') return false;
    if (value.__offlineFile === true) return true;
    if (Array.isArray(value)) return value.some(containsSerializedFile);
    return Object.values(value).some(containsSerializedFile);
}

function appendToFormData(fd: FormData, key: string, value: any): void {
    if (value === null || value === undefined) return;
    if (value && typeof value === 'object' && value.__offlineFile === true) {
        const blob = base64ToBlob(value.base64, value.type);
        fd.append(key, blob, value.name || 'archivo.bin');
        return;
    }
    if (Array.isArray(value)) {
        value.forEach((item, idx) => appendToFormData(fd, `${key}[${idx}]`, item));
        return;
    }
    if (typeof value === 'object') {
        Object.entries(value).forEach(([k, v]) => appendToFormData(fd, `${key}[${k}]`, v));
        return;
    }
    fd.append(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value));
}

/**
 * Enqueues any generic CRUD mutation (POST/PUT/PATCH/DELETE) into IndexedDB when offline.
 * Includes a 3-second deduplication window to prevent accidental double-clicks if a modal stays open.
 */
export async function enqueueOfflineHttpMutation(params: {
    url: string;
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    data: any;
    label: string;
}): Promise<{ queued: boolean; duplicated?: boolean; uuid?: string }> {
    const serializedData = await serializeOfflineValue(params.data ?? {});
    const fingerprint = `${params.method}|${params.url}|${JSON.stringify(serializedData).slice(0, 500)}`;
    const now = Date.now();
    const lastSeen = recentMutationFingerprints.get(fingerprint);

    if (lastSeen && now - lastSeen < 3000) {
        return { queued: false, duplicated: true };
    }
    recentMutationFingerprints.set(fingerprint, now);

    const opUuid = crypto.randomUUID();

    await db.syncQueue.add({
        uuid: opUuid,
        entity_type: 'HTTP_MUTATION',
        operation_type: params.method === 'DELETE' ? 'UPDATE' : (params.method === 'POST' ? 'CREATE' : 'UPDATE'),
        payload: {
            url: params.url,
            method: params.method,
            data: serializedData,
            label: params.label,
            has_files: containsSerializedFile(serializedData),
        },
        status: 'PENDING',
        retry_count: 0,
        client_timestamp: new Date().toISOString(),
    });

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('simaq:offline-mutation-queued', {
            detail: { uuid: opUuid, url: params.url, method: params.method, label: params.label },
        }));
        window.dispatchEvent(new CustomEvent('simaq:sync-finished'));
    }

    return { queued: true, uuid: opUuid };
}

/**
 * Synchronize all pending and failed operations to the server.
 * 1) Structured domain operations (CUSTOMER -> PURCHASE -> SALE) via /api/v1/sync/batch in safe micro-batches.
 * 2) Generic CRUD mutations (HTTP_MUTATION) replayed chronologically with redirect: 'manual' and CSRF protection.
 */
export async function syncPendingOperations(branchId?: number): Promise<SyncBatchResult> {
    if (isSyncInFlight) {
        return { syncedCount: 0, failedCount: 0, results: [] };
    }

    // 1. Reconcile any missing queue items and unstick frozen SYNCING states
    await reconcileSyncQueue();

    // 2. Fetch both PENDING and FAILED operations so failures can be retried
    const pendingOps = await db.syncQueue
        .filter(op => op.status === 'PENDING' || op.status === 'FAILED')
        .toArray();

    if (pendingOps.length === 0) {
        return { syncedCount: 0, failedCount: 0, results: [] };
    }

    const structuredOps = pendingOps.filter(op => op.entity_type !== 'HTTP_MUTATION');
    const httpMutationOps = pendingOps
        .filter(op => op.entity_type === 'HTTP_MUTATION')
        .sort((a, b) => new Date(a.client_timestamp).getTime() - new Date(b.client_timestamp).getTime());

    // Sort structured ops by dependency priority (CUSTOMER -> PURCHASE -> SALE) then client_timestamp
    const priorityMap: Record<string, number> = { CUSTOMER: 1, PURCHASE: 2, SALE: 3 };
    structuredOps.sort((a, b) => {
        const pA = priorityMap[a.entity_type] ?? 99;
        const pB = priorityMap[b.entity_type] ?? 99;
        if (pA !== pB) return pA - pB;
        return new Date(a.client_timestamp).getTime() - new Date(b.client_timestamp).getTime();
    });

    isSyncInFlight = true;

    // Mark as SYNCING locally
    const ids = pendingOps.map(op => op.id!).filter(Boolean);
    await db.syncQueue.where('id').anyOf(ids).modify({ status: 'SYNCING' });

    // Split structured ops into safe micro-batches: operations with base64 file attachments go 1-by-1 to avoid Nginx 413
    const chunks: SyncQueueItem[][] = [];
    let currentLightweightChunk: SyncQueueItem[] = [];

    for (const op of structuredOps) {
        const hasHeavyFile = Boolean(op.payload?.document_file?.base64);
        if (hasHeavyFile) {
            if (currentLightweightChunk.length > 0) {
                chunks.push(currentLightweightChunk);
                currentLightweightChunk = [];
            }
            chunks.push([op]);
        } else {
            currentLightweightChunk.push(op);
            if (currentLightweightChunk.length >= 20) {
                chunks.push(currentLightweightChunk);
                currentLightweightChunk = [];
            }
        }
    }
    if (currentLightweightChunk.length > 0) {
        chunks.push(currentLightweightChunk);
    }

    const sendChunk = async (chunkOps: SyncQueueItem[]) => {
        const operationsPayload = chunkOps.map(op => ({
            uuid: op.uuid,
            entity_type: op.entity_type === 'SALE' ? 'Sale' : op.entity_type === 'PURCHASE' ? 'Purchase' : op.entity_type === 'CUSTOMER' ? 'Customer' : op.entity_type,
            operation_type: op.operation_type,
            payload: op.payload,
            client_timestamp: op.client_timestamp,
        }));

        const postBatch = async () => {
            return fetch('/api/v1/sync/batch', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    'X-XSRF-TOKEN': getCsrfToken(),
                },
                credentials: 'same-origin',
                body: JSON.stringify({
                    branch_id: branchId,
                    operations: operationsPayload,
                }),
            });
        };

        let response = await postBatch();

        // Auto-recover from expired CSRF token (419) after long offline periods
        if (response.status === 419) {
            const sessionState = await refreshCsrfSession();
            if (sessionState === 'ok') {
                response = await postBatch();
            } else if (sessionState === 'unauthenticated') {
                throw new Error('Tu sesión expiró mientras estabas sin internet. Inicia sesión nuevamente para sincronizar tus operaciones pendientes.');
            }
        }

        if (response.status === 401 || response.status === 403) {
            throw new Error('Tu sesión expiró mientras estabas sin internet. Inicia sesión nuevamente para sincronizar tus operaciones pendientes.');
        }

        if (!response.ok) {
            throw new Error(`Error en sincronización (${response.status}): ${response.statusText}`);
        }

        const data = await response.json();
        return data.results || [];
    };

    try {
        const allResults: SyncBatchResult['results'] = [];

        // A. Process structured operations (CUSTOMER -> PURCHASE -> SALE)
        for (const chunk of chunks) {
            const chunkResults = await sendChunk(chunk);
            allResults.push(...chunkResults);
        }

        // B. Process generic HTTP_MUTATION queue chronologically with redirect: 'manual'
        if (httpMutationOps.length > 0) {
            const sessionState = await refreshCsrfSession();
            if (sessionState === 'unauthenticated') {
                throw new Error('Tu sesión expiró mientras estabas sin internet. Inicia sesión nuevamente para sincronizar tus operaciones pendientes.');
            }
            if (sessionState === 'offline') {
                throw new Error('El servidor no responde todavía. Se reintentará automáticamente.');
            }

            for (const op of httpMutationOps) {
                const targetUrl = op.payload?.url;
                const httpMethod = String(op.payload?.method || 'POST').toUpperCase();
                const payloadData = op.payload?.data ?? {};
                const hasFiles = Boolean(op.payload?.has_files || containsSerializedFile(payloadData));

                const executeMutation = async () => {
                    const headers: Record<string, string> = {
                        'Accept': 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                        'X-XSRF-TOKEN': getCsrfToken(),
                    };

                    let fetchMethod = httpMethod;
                    let body: BodyInit | undefined;

                    if (hasFiles) {
                        const fd = new FormData();
                        if (httpMethod !== 'POST') {
                            fetchMethod = 'POST';
                            fd.append('_method', httpMethod);
                        }
                        Object.entries(payloadData).forEach(([k, v]) => appendToFormData(fd, k, v));
                        body = fd;
                    } else {
                        headers['Content-Type'] = 'application/json';
                        if (httpMethod !== 'GET') {
                            body = JSON.stringify(payloadData);
                        }
                    }

                    return fetch(targetUrl, {
                        method: fetchMethod,
                        headers,
                        credentials: 'same-origin',
                        redirect: 'manual',
                        body,
                    });
                };

                let res = await executeMutation();

                if (res.status === 419) {
                    const refreshed = await refreshCsrfSession();
                    if (refreshed === 'ok') {
                        res = await executeMutation();
                    }
                }

                // With redirect: 'manual', Laravel 302/303 produces response.type === 'opaqueredirect' (status 0)
                // Also treat DELETE 404 as idempotent SUCCESS (record already deleted on server)
                const isSuccess =
                    res.type === 'opaqueredirect' ||
                    res.ok ||
                    (httpMethod === 'DELETE' && res.status === 404);

                if (isSuccess) {
                    allResults.push({
                        uuid: op.uuid,
                        status: 'SUCCESS',
                        message: `${op.payload?.label || 'Operación'} sincronizada.`,
                    });
                } else if (res.status === 401 || res.status === 403) {
                    throw new Error('Tu sesión expiró mientras estabas sin internet. Inicia sesión nuevamente para sincronizar tus operaciones pendientes.');
                } else {
                    let errorMsg = `Error del servidor (${res.status})`;
                    try {
                        const errJson = await res.json();
                        if (errJson?.errors && typeof errJson.errors === 'object') {
                            const firstField = Object.values(errJson.errors)[0];
                            if (Array.isArray(firstField) && firstField.length > 0) {
                                errorMsg = String(firstField[0]);
                            }
                        } else if (errJson?.message) {
                            errorMsg = String(errJson.message);
                        }
                    } catch {
                        // keep status fallback
                    }

                    allResults.push({
                        uuid: op.uuid,
                        status: 'FAILED',
                        message: errorMsg,
                    });
                }
            }
        }

        const results = allResults;

        let syncedCount = 0;
        let failedCount = 0;

        await db.transaction('rw', [db.syncQueue, db.offlineSales, db.offlinePurchases], async () => {
            for (const res of results) {
                const queueItem = pendingOps.find(op => op.uuid === res.uuid);
                if (!queueItem) continue;

                if (res.status === 'SUCCESS') {
                    syncedCount++;
                    await db.syncQueue.where('uuid').equals(res.uuid).modify({
                        status: 'SYNCED',
                        error_message: undefined,
                    });

                    // Also mark offlineSale
                    const saleUuid = queueItem.payload?.uuid;
                    if (saleUuid && queueItem.entity_type === 'SALE') {
                        await db.offlineSales.where('uuid').equals(saleUuid).modify({
                            sync_status: 'SYNCED',
                            sale_number: res.sale_number || queueItem.payload.temp_sale_number,
                        });
                    }

                    // Also mark offlinePurchase
                    const purchaseUuid = queueItem.payload?.uuid;
                    if (purchaseUuid && queueItem.entity_type === 'PURCHASE') {
                        await db.offlinePurchases.where('uuid').equals(purchaseUuid).modify({
                            sync_status: 'SYNCED',
                            temp_purchase_number: res.purchase_number || res.sale_number || queueItem.payload.temp_purchase_number,
                        });
                    }
                } else {
                    failedCount++;
                    await db.syncQueue.where('uuid').equals(res.uuid).modify({
                        status: 'FAILED',
                        error_message: res.message || 'Error no especificado por el servidor',
                        retry_count: (queueItem.retry_count || 0) + 1,
                    });

                    // Also mark offlineSale / offlinePurchase as FAILED
                    const saleUuid = queueItem.payload?.uuid;
                    if (saleUuid && queueItem.entity_type === 'SALE') {
                        await db.offlineSales.where('uuid').equals(saleUuid).modify({
                            sync_status: 'FAILED',
                        });
                    }
                    const purchaseUuid = queueItem.payload?.uuid;
                    if (purchaseUuid && queueItem.entity_type === 'PURCHASE') {
                        await db.offlinePurchases.where('uuid').equals(purchaseUuid).modify({
                            sync_status: 'FAILED',
                        });
                    }
                }
            }
        });

        // Fire custom window event so reactive UI components know sync finished
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('simaq:sync-finished', { detail: { syncedCount, failedCount } }));
        }

        // Re-download catalog in background to ensure local stock matches server 100%
        downloadCatalog(branchId).catch(err => {
            console.warn('[SyncService] Post-sync catalog refresh error:', err);
        });

        return { syncedCount, failedCount, results };
    } catch (err: any) {
        // Rollback remaining SYNCING items to PENDING
        await db.syncQueue.where('id').anyOf(ids).filter(q => q.status === 'SYNCING').modify({
            status: 'PENDING',
            error_message: err.message,
        });
        throw err;
    } finally {
        isSyncInFlight = false;
    }
}

/**
 * Searches products in local IndexedDB by name, reference code, barcode, brand, or category.
 * Uses accent-insensitive, case-insensitive, and tokenized multi-word search.
 */
export async function searchLocalProducts(query: string, branchId?: number, limit = 20): Promise<any[]> {
    const trimmed = (query || '').trim();
    if (!trimmed) {
        return await db.products.limit(limit).toArray();
    }
    if (trimmed.length < 2) {
        return [];
    }

    const clean = normalizeSearch(trimmed).trim();
    if (!clean) return [];

    const tokens = clean.split(/\s+/).filter(t => t.length > 0);

    return await db.products
        .filter(p => {
            const name = normalizeSearch(p.name);
            const ref = normalizeSearch(p.primary_reference);
            const barcode = normalizeSearch(p.barcode);
            const brand = normalizeSearch(p.brand_name);
            const category = normalizeSearch(p.category_name);

            // Strip special chars for reference codes (e.g. "FIL-001" -> "fil001")
            const cleanRef = ref.replace(/[^a-z0-9]/g, '');

            const haystack = `${name} ${ref} ${cleanRef} ${barcode} ${brand} ${category}`;

            const matchesAllTokens = tokens.every(token => {
                const cleanToken = token.replace(/[^a-z0-9]/g, '');
                return haystack.includes(token) || (cleanToken.length > 1 && haystack.includes(cleanToken));
            });

            if (!matchesAllTokens) return false;
            if (branchId && p.branch_id && p.branch_id > 0 && p.branch_id !== branchId) return false;

            return true;
        })
        .limit(limit)
        .toArray();
}
