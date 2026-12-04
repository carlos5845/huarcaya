import { Head, router, setLayoutProps, useForm, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    CheckCircle2,
    CloudDownload,
    Database,
    Download,
    FileText,
    HardDrive,
    RefreshCw,
    RotateCcw,
    ShieldCheck,
    Trash2,
    Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import SystemMaintenanceController from '@/actions/App/Http/Controllers/SystemMaintenanceController';
import InputError from '@/components/input-error';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from '@/components/ui/card';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import type { BreadcrumbItem } from '@/types';

const breadcrumbs: BreadcrumbItem[] = [
    { title: 'Administración', href: '#' },
    { title: 'Respaldo y Sistema', href: SystemMaintenanceController.index.url() },
];

interface DatabaseInfo {
    driver: string;
    sqlite_supported: boolean;
    database_path: string;
    database_size_bytes: number;
    database_size_human: string;
    backup_directory: string;
    backups_count: number;
    max_backups: number;
}

interface BackupItem {
    filename: string;
    type: 'manual' | 'auto-daily' | 'pre-restore' | 'pre-update' | string;
    size_bytes: number;
    size_human: string;
    created_at: string;
}

interface LogInfo {
    exists: boolean;
    path: string;
    size_bytes: number;
    size_human: string;
    updated_at: string | null;
}

interface UpdaterStatus {
    current_version: string;
    enabled: boolean;
    running_in_desktop: boolean;
    auto_download: boolean;
    provider: string;
    repository: string;
    state: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'not_available' | 'cancelled' | 'error' | string;
    available_version: string | null;
    release_name: string | null;
    release_notes: string | null;
    checked_at: string | null;
    message: string | null;
}

interface PageProps {
    database: DatabaseInfo;
    backups: BackupItem[];
    logInfo: LogInfo;
    updater: UpdaterStatus;
}

function formatDateTime(iso: string | null): string {
    if (!iso) {
        return '—';
    }

    try {
        return new Intl.DateTimeFormat('es-PE', {
            dateStyle: 'medium',
            timeStyle: 'short',
        }).format(new Date(iso));
    } catch {
        return iso;
    }
}

function getBackupTypeBadge(type: string) {
    switch (type) {
        case 'auto-daily':
            return <Badge variant="secondary">Auto diario</Badge>;
        case 'pre-restore':
            return <Badge variant="outline">Pre-restauración</Badge>;
        case 'pre-update':
            return <Badge variant="outline">Pre-actualización</Badge>;
        default:
            return <Badge variant="default">Manual</Badge>;
    }
}

function getUpdaterBadge(state: string, enabled: boolean) {
    if (!enabled) {
        return <Badge variant="outline">Desactivado en dev</Badge>;
    }

    switch (state) {
        case 'checking':
            return <Badge variant="secondary">Buscando...</Badge>;
        case 'available':
        case 'downloading':
            return <Badge variant="secondary">Descargando...</Badge>;
        case 'downloaded':
            return <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">Lista para instalar</Badge>;
        case 'not_available':
            return <Badge variant="outline">Al día</Badge>;
        case 'error':
            return <Badge variant="destructive">Error de conexión</Badge>;
        default:
            return <Badge variant="outline">Listo</Badge>;
    }
}

export default function SystemMaintenance({
    database,
    backups,
    logInfo,
    updater,
}: PageProps) {
    const pageProps = usePage().props as { flash?: { success?: string; error?: string } };
    const [creatingBackup, setCreatingBackup] = useState(false);
    const [deletingFilename, setDeletingFilename] = useState<string | null>(null);
    const [updaterBusy, setUpdaterBusy] = useState(false);
    const [restoreModalOpen, setRestoreModalOpen] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const restoreForm = useForm<{
        backup_file: File | null;
        password: string;
    }>({
        backup_file: null,
        password: '',
    });

    useEffect(() => {
        setLayoutProps({ breadcrumbs });
    }, []);

    // Poll updater status while checking or downloading in the background
    useEffect(() => {
        if (!['checking', 'available', 'downloading'].includes(updater.state)) {
            return;
        }

        const interval = window.setInterval(() => {
            router.reload({ only: ['updater'] });
        }, 4000);

        return () => window.clearInterval(interval);
    }, [updater.state]);

    const handleCreateBackup = () => {
        setCreatingBackup(true);
        router.post(
            SystemMaintenanceController.createBackup.url(),
            {},
            {
                preserveScroll: true,
                onFinish: () => setCreatingBackup(false),
            },
        );
    };

    const handleDeleteBackup = (filename: string) => {
        if (!window.confirm(`¿Eliminar el respaldo "${filename}"? Esta acción no se puede deshacer.`)) {
            return;
        }

        setDeletingFilename(filename);
        router.delete(SystemMaintenanceController.destroyBackup.url(filename), {
            preserveScroll: true,
            onFinish: () => setDeletingFilename(null),
        });
    };

    const handleRestoreSubmit = (e: React.FormEvent) => {
        e.preventDefault();

        restoreForm.post(SystemMaintenanceController.restoreBackup.url(), {
            forceFormData: true,
            preserveScroll: true,
            onSuccess: () => {
                restoreForm.reset();
                if (fileInputRef.current) {
                    fileInputRef.current.value = '';
                }
                setRestoreModalOpen(false);
            },
        });
    };

    const handleCheckUpdates = () => {
        setUpdaterBusy(true);
        router.post(
            SystemMaintenanceController.checkUpdates.url(),
            {},
            {
                preserveScroll: true,
                onFinish: () => setUpdaterBusy(false),
            },
        );
    };

    const handleDownloadUpdate = () => {
        setUpdaterBusy(true);
        router.post(
            SystemMaintenanceController.downloadUpdate.url(),
            {},
            {
                preserveScroll: true,
                onFinish: () => setUpdaterBusy(false),
            },
        );
    };

    const handleInstallUpdate = () => {
        if (
            !window.confirm(
                'SIMAQ creará un respaldo automático de seguridad y luego se reiniciará para instalar la nueva versión. ¿Deseas continuar?',
            )
        ) {
            return;
        }

        setUpdaterBusy(true);
        router.post(
            SystemMaintenanceController.installUpdate.url(),
            {},
            {
                preserveScroll: true,
                onFinish: () => setUpdaterBusy(false),
            },
        );
    };

    return (
        <>
            <Head title="Respaldo y Sistema" />

            <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight">
                            Respaldo y Mantenimiento del Sistema
                        </h1>
                        <p className="text-sm text-muted-foreground">
                            Gestiona copias de seguridad de la base de datos, actualizaciones automáticas y registros de soporte.
                        </p>
                    </div>
                    <Badge variant="outline" className="w-fit gap-1.5 px-3 py-1">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                        Solo Super Admin
                    </Badge>
                </div>

                {pageProps.flash?.success && (
                    <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        <AlertTitle>Operación completada</AlertTitle>
                        <AlertDescription>{pageProps.flash.success}</AlertDescription>
                    </Alert>
                )}

                {pageProps.flash?.error && (
                    <Alert variant="destructive">
                        <AlertTriangle className="h-4 w-4" />
                        <AlertTitle>No se pudo completar la operación</AlertTitle>
                        <AlertDescription>{pageProps.flash.error}</AlertDescription>
                    </Alert>
                )}

                {/* Row 1: Auto-Updater & Support Logs */}
                <div className="grid gap-6 md:grid-cols-2">
                    <Card>
                        <CardHeader className="flex flex-row items-start justify-between space-y-0">
                            <div>
                                <CardTitle className="flex items-center gap-2 text-base">
                                    <CloudDownload className="h-4 w-4 text-primary" />
                                    Actualizaciones de SIMAQ
                                </CardTitle>
                                <CardDescription>
                                    Canal GitHub Releases ({updater.repository || 'No configurado'})
                                </CardDescription>
                            </div>
                            {getUpdaterBadge(updater.state, updater.enabled)}
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/30 p-3 text-sm">
                                <div>
                                    <span className="text-xs text-muted-foreground">Versión instalada</span>
                                    <p className="font-semibold">v{updater.current_version}</p>
                                </div>
                                <div>
                                    <span className="text-xs text-muted-foreground">Última verificación</span>
                                    <p className="font-medium">{formatDateTime(updater.checked_at)}</p>
                                </div>
                            </div>

                            {updater.message && (
                                <p className="text-sm text-muted-foreground">{updater.message}</p>
                            )}

                            {updater.available_version && (
                                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-sm dark:border-emerald-900 dark:bg-emerald-950/30">
                                    <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                                        Nueva versión disponible: v{updater.available_version}
                                        {updater.release_name ? ` — ${updater.release_name}` : ''}
                                    </p>
                                    {updater.release_notes && (
                                        <p className="mt-1 whitespace-pre-line text-xs text-emerald-800 dark:text-emerald-300">
                                            {updater.release_notes}
                                        </p>
                                    )}
                                </div>
                            )}

                            <div className="flex flex-wrap gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={handleCheckUpdates}
                                    disabled={!updater.enabled || updaterBusy || updater.state === 'checking'}
                                >
                                    <RefreshCw
                                        className={`mr-2 h-4 w-4 ${updater.state === 'checking' ? 'animate-spin' : ''}`}
                                    />
                                    Buscar actualizaciones
                                </Button>

                                {updater.state === 'available' && !updater.auto_download && (
                                    <Button
                                        type="button"
                                        size="sm"
                                        onClick={handleDownloadUpdate}
                                        disabled={updaterBusy}
                                    >
                                        <CloudDownload className="mr-2 h-4 w-4" />
                                        Descargar v{updater.available_version}
                                    </Button>
                                )}

                                {updater.state === 'downloaded' && (
                                    <Button
                                        type="button"
                                        size="sm"
                                        className="bg-emerald-600 text-white hover:bg-emerald-700"
                                        onClick={handleInstallUpdate}
                                        disabled={updaterBusy}
                                    >
                                        <RotateCcw className="mr-2 h-4 w-4" />
                                        Respaldar y reiniciar para actualizar
                                    </Button>
                                )}
                            </div>

                            {!updater.enabled && (
                                <p className="text-xs text-muted-foreground">
                                    Las actualizaciones automáticas se activan únicamente en el instalador compilado de Windows (.exe).
                                </p>
                            )}
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2 text-base">
                                <FileText className="h-4 w-4 text-primary" />
                                Soporte Técnico y Diagnóstico
                            </CardTitle>
                            <CardDescription>
                                Descarga el registro de eventos del sistema para diagnóstico rápido ante incidencias.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/30 p-3 text-sm">
                                <div>
                                    <span className="text-xs text-muted-foreground">Archivo de registro</span>
                                    <p className="font-semibold">
                                        {logInfo.exists ? logInfo.size_human : 'Sin registros'}
                                    </p>
                                </div>
                                <div>
                                    <span className="text-xs text-muted-foreground">Última actividad</span>
                                    <p className="font-medium">{formatDateTime(logInfo.updated_at)}</p>
                                </div>
                            </div>

                            <div className="flex flex-wrap gap-2">
                                <Button
                                    asChild={logInfo.exists}
                                    variant="outline"
                                    size="sm"
                                    disabled={!logInfo.exists}
                                >
                                    {logInfo.exists ? (
                                        <a href={SystemMaintenanceController.downloadLogs.url()}>
                                            <Download className="mr-2 h-4 w-4" />
                                            Descargar Logs de Soporte (.log)
                                        </a>
                                    ) : (
                                        <span>
                                            <Download className="mr-2 inline h-4 w-4" />
                                            Sin logs disponibles
                                        </span>
                                    )}
                                </Button>
                            </div>

                            <p className="text-xs text-muted-foreground">
                                Antes de solicitar soporte por algún error inesperado, descarga este archivo y compártelo con el equipo técnico.
                            </p>
                        </CardContent>
                    </Card>
                </div>

                {/* Row 2: Database Backup & Restore */}
                <Card>
                    <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <CardTitle className="flex items-center gap-2 text-lg">
                                <Database className="h-5 w-5 text-primary" />
                                Respaldo y Restauración de Base de Datos
                            </CardTitle>
                            <CardDescription>
                                Motor activo: <strong className="uppercase">{database.driver}</strong>
                                {database.sqlite_supported && (
                                    <>
                                        {' · '}Tamaño actual: <strong>{database.database_size_human}</strong>
                                        {' · '}Retención local: últimos {database.max_backups} respaldos
                                    </>
                                )}
                            </CardDescription>
                        </div>

                        {database.sqlite_supported && (
                            <div className="flex flex-wrap gap-2">
                                <Button
                                    type="button"
                                    onClick={handleCreateBackup}
                                    disabled={creatingBackup}
                                >
                                    <HardDrive className="mr-2 h-4 w-4" />
                                    {creatingBackup ? 'Generando respaldo...' : 'Crear Respaldo Ahora'}
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => setRestoreModalOpen(true)}
                                >
                                    <Upload className="mr-2 h-4 w-4" />
                                    Restaurar desde Archivo
                                </Button>
                            </div>
                        )}
                    </CardHeader>

                    <CardContent className="space-y-4">
                        {!database.sqlite_supported ? (
                            <Alert>
                                <Database className="h-4 w-4" />
                                <AlertTitle>Entorno de servidor ({database.driver})</AlertTitle>
                                <AlertDescription>
                                    El respaldo y restauración directa de archivos <code>.sqlite</code> solo aplica cuando SIMAQ se ejecuta en modo escritorio local con SQLite. En despliegues con PostgreSQL, los respaldos se administran desde el servidor de base de datos.
                                </AlertDescription>
                            </Alert>
                        ) : backups.length === 0 ? (
                            <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                                Aún no hay copias de seguridad guardadas. Haz clic en{' '}
                                <strong>Crear Respaldo Ahora</strong> para generar tu primera copia.
                            </div>
                        ) : (
                            <div className="rounded-md border">
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Archivo</TableHead>
                                            <TableHead>Tipo</TableHead>
                                            <TableHead>Fecha</TableHead>
                                            <TableHead>Tamaño</TableHead>
                                            <TableHead className="text-right">Acciones</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {backups.map((backup) => (
                                            <TableRow key={backup.filename}>
                                                <TableCell className="font-mono text-xs">
                                                    {backup.filename}
                                                </TableCell>
                                                <TableCell>{getBackupTypeBadge(backup.type)}</TableCell>
                                                <TableCell className="text-sm">
                                                    {formatDateTime(backup.created_at)}
                                                </TableCell>
                                                <TableCell className="text-sm">
                                                    {backup.size_human}
                                                </TableCell>
                                                <TableCell className="text-right">
                                                    <div className="flex justify-end gap-2">
                                                        <Button asChild size="sm" variant="outline">
                                                            <a
                                                                href={SystemMaintenanceController.downloadBackup.url(
                                                                    backup.filename,
                                                                )}
                                                            >
                                                                <Download className="mr-1.5 h-3.5 w-3.5" />
                                                                Descargar
                                                            </a>
                                                        </Button>
                                                        <Button
                                                            type="button"
                                                            size="sm"
                                                            variant="ghost"
                                                            className="text-destructive hover:text-destructive"
                                                            disabled={deletingFilename === backup.filename}
                                                            onClick={() =>
                                                                handleDeleteBackup(backup.filename)
                                                            }
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                        </Button>
                                                    </div>
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>

            {/* Restore Confirmation Dialog */}
            <Dialog open={restoreModalOpen} onOpenChange={setRestoreModalOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-destructive">
                            <AlertTriangle className="h-5 w-5" />
                            Restaurar Base de Datos
                        </DialogTitle>
                        <DialogDescription>
                            Esta acción reemplazará todos los datos actuales con el contenido del respaldo seleccionado. Antes de sobrescribir, SIMAQ guardará automáticamente una copia de seguridad de emergencia.
                        </DialogDescription>
                    </DialogHeader>

                    <form onSubmit={handleRestoreSubmit} className="space-y-4">
                        <div className="grid gap-2">
                            <Label htmlFor="backup_file">Archivo de respaldo (.sqlite)</Label>
                            <Input
                                ref={fileInputRef}
                                id="backup_file"
                                type="file"
                                accept=".sqlite,.db"
                                onChange={(e) =>
                                    restoreForm.setData(
                                        'backup_file',
                                        e.target.files?.[0] ?? null,
                                    )
                                }
                                required
                            />
                            <InputError message={restoreForm.errors.backup_file} />
                        </div>

                        <div className="grid gap-2">
                            <Label htmlFor="restore_password">
                                Confirma tu contraseña de Super Admin
                            </Label>
                            <Input
                                id="restore_password"
                                type="password"
                                value={restoreForm.data.password}
                                onChange={(e) =>
                                    restoreForm.setData('password', e.target.value)
                                }
                                placeholder="Ingresa tu contraseña actual"
                                autoComplete="current-password"
                                required
                            />
                            <InputError message={restoreForm.errors.password} />
                        </div>

                        <DialogFooter>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setRestoreModalOpen(false)}
                                disabled={restoreForm.processing}
                            >
                                Cancelar
                            </Button>
                            <Button
                                type="submit"
                                variant="destructive"
                                disabled={restoreForm.processing || !restoreForm.data.backup_file}
                            >
                                {restoreForm.processing
                                    ? 'Restaurando...'
                                    : 'Confirmar y Restaurar'}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </>
    );
}
