/** Reference dictionary: every other language must have the same keys and placeholders. */
const en = {
  'loading': 'Connecting…',
  'service.down': 'The NativePHP service does not answer',
  'app.none': 'No NativePHP app here',
  'app.noneHint': 'Open a session in a project whose composer.json requires nativephp/mobile.',
  'app.choose': 'App to show',
  'app.elsewhere': 'other project',
  'app.showHere': 'Show {name} here',
  'action.start': 'Start',
  'action.stop': 'Stop',
  'action.rebuild': 'Rebuild',
  'action.relaunch': 'Reopen the app',
  'action.reload': 'Reload',
  'action.retry': 'Try again',
  'action.failed': 'The NativePHP service did not accept the action. Try again.',
  'details': 'Details',
  'state.stopped': 'Stopped',
  'state.stoppedIdle': 'Stopped, idle',
  'state.missing': 'Missing: {count}',
  'state.booting': 'Starting the phone',
  'state.installingProject': 'Creating the Android project',
  'state.building': 'Compiling',
  'state.launching': 'First launch',
  'state.reloading': 'Reloading…',
  'state.ready': 'Up to date, {time}',
  'state.needsRebuild': 'Rebuild needed',
  'hint.stoppedIdle': 'The phone stopped after 30 min without any action, to free the memory of the server.',
  'hint.elsewhere': 'The phone shows {shown}, from another project. "Show {name} here" replaces it.',
  'hint.booting': 'The phone takes 1 to 3 minutes to start.',
  'hint.installingProject': 'NativePHP prepares the Android project. This happens once.',
  'hint.building': 'The first compilation takes several minutes, the next ones less.',
  'hint.launching': 'The app unpacks its files on the phone. This takes 1 to 4 minutes.',
  'hint.reloading': 'The changed files are on the phone. The app restarts its code.',
  'hint.ready': 'Changes to the app show up on their own.',
  'hint.needsRebuild': 'The .env file, composer.lock or the Android project changed. Rebuild to see it in the app.',
  'project.title': 'Create the Android project?',
  'project.body': 'This app has no nativephp/android folder. "php artisan native:install android" creates it. It can also change files tracked by git: nativephp.lock, native and config/nativephp.php.',
  'project.confirm': 'Create and start',
  'project.cancel': 'Cancel',
  'error.prerequisites': 'Something is missing',
  'error.emulatorFailed': 'The phone did not start',
  'error.bootTimeout': 'Phone too slow to start',
  'error.emulatorLost': 'The phone stopped',
  'error.installFailed': 'The Android project was not created',
  'error.buildFailed': 'Compilation failed',
  'error.launchTimeout': 'The app shows nothing',
  'error.appCrashed': 'The app crashed',
  'error.reloadFailed': 'Reloading failed',
  'error.unexpected': 'Unexpected error',
  'errorHint.prerequisites': 'Get what is missing below, then start again.',
  'errorHint.emulatorFailed': 'Read the lines below, then try again. The server may lack memory.',
  'errorHint.bootTimeout': 'The server is probably busy. Try again in a moment.',
  'errorHint.emulatorLost': 'The emulator ended on its own, often for lack of memory. Start it again.',
  'errorHint.installFailed': 'Fix the cause below, then try again.',
  'errorHint.buildFailed': 'Fix the cause below, then rebuild.',
  'errorHint.launchTimeout': 'The app was installed but drew no screen in 10 minutes. Reopen it.',
  'errorHint.appCrashed': 'Fix the cause below if it comes from your code, then reopen the app.',
  'errorHint.reloadFailed': 'The app did not reload in 30 seconds. Reload again, or rebuild if it persists.',
  'errorHint.unexpected': 'Try again. If it persists, restart the extension.',
  'need.title': 'Needed to run the app',
  'need.allGood': 'Everything needed is here.',
  'need.kvm': 'Hardware acceleration (KVM) is not accessible. Run this, then open a new session on the server.',
  'need.emulator': 'The Android emulator is not installed.',
  'need.image': 'The Android 15 system image is not installed (about 2 GB).',
  'need.platformTools': 'The Android platform tools (adb) are not installed.',
  'need.jdk': 'No JDK 17 or later with javac.',
  'need.xcb': 'The libX11-xcb library, used by the emulator, is missing. The download takes a few seconds and stays in the extension folder.',
  'need.php': 'PHP is not installed.',
  'need.composer': 'Composer is not installed.',
  'need.phpVersion': 'The app is locked to PHP {locked}, the server has PHP {installed}. Install PHP {locked}, or move the app to PHP {installed}: this changes nativephp.lock, tracked by git.',
  'need.dependencies': 'The Composer dependencies are not installed.',
  'need.env': 'The app has no .env file.',
  'need.download': 'Download',
  'need.downloading': 'Downloading…',
  'need.downloadFailed': 'The download failed: {message}',
  'copy': 'Copy',
  'copied': 'Copied',
  'copyLabel': 'Copy the command: {command}',
  'log.build': 'Compilation log',
  'log.app': 'App log',
  'log.crashes': 'Recent crashes',
  'log.lines': 'Last lines',
  'log.empty': 'Nothing yet.',
} satisfies Record<string, string>;

const fr: Record<keyof typeof en, string> = {
  'loading': 'Connexion…',
  'service.down': 'Le service NativePHP ne répond pas',
  'app.none': "Pas d'app NativePHP ici",
  'app.noneHint': 'Ouvrez une session dans un projet dont le composer.json demande nativephp/mobile.',
  'app.choose': 'App à afficher',
  'app.elsewhere': 'autre projet',
  'app.showHere': 'Afficher {name} ici',
  'action.start': 'Démarrer',
  'action.stop': 'Arrêter',
  'action.rebuild': 'Recompiler',
  'action.relaunch': "Rouvrir l'app",
  'action.reload': 'Recharger',
  'action.retry': 'Réessayer',
  'action.failed': "Le service NativePHP n'a pas accepté l'action. Réessayez.",
  'details': 'Détails',
  'state.stopped': 'Arrêté',
  'state.stoppedIdle': 'Arrêté, inactif',
  'state.missing': 'Manquants : {count}',
  'state.booting': 'Démarrage du téléphone',
  'state.installingProject': 'Création du projet Android',
  'state.building': 'Compilation',
  'state.launching': 'Premier lancement',
  'state.reloading': 'Rechargement…',
  'state.ready': 'À jour, {time}',
  'state.needsRebuild': 'Recompilation nécessaire',
  'hint.stoppedIdle': "Le téléphone s'est arrêté après 30 min sans action, pour libérer la mémoire du serveur.",
  'hint.elsewhere': "Le téléphone affiche {shown}, d'un autre projet. « Afficher {name} ici » la remplace.",
  'hint.booting': 'Le téléphone met 1 à 3 minutes à démarrer.',
  'hint.installingProject': "NativePHP prépare le projet Android. Cela n'arrive qu'une fois.",
  'hint.building': 'La première compilation prend plusieurs minutes, les suivantes moins.',
  'hint.launching': "L'app décompresse ses fichiers sur le téléphone. Cela prend 1 à 4 minutes.",
  'hint.reloading': "Les fichiers modifiés sont sur le téléphone. L'app relance son code.",
  'hint.ready': "Les modifications de l'app s'affichent toutes seules.",
  'hint.needsRebuild': "Le fichier .env, composer.lock ou le projet Android a changé. Recompilez pour le voir dans l'app.",
  'project.title': 'Créer le projet Android ?',
  'project.body': "Cette app n'a pas de dossier nativephp/android. « php artisan native:install android » le crée. La commande peut aussi modifier des fichiers suivis par git : nativephp.lock, native et config/nativephp.php.",
  'project.confirm': 'Créer et démarrer',
  'project.cancel': 'Annuler',
  'error.prerequisites': 'Il manque quelque chose',
  'error.emulatorFailed': "Le téléphone n'a pas démarré",
  'error.bootTimeout': 'Téléphone trop lent à démarrer',
  'error.emulatorLost': "Le téléphone s'est arrêté",
  'error.installFailed': "Le projet Android n'a pas été créé",
  'error.buildFailed': 'La compilation a échoué',
  'error.launchTimeout': "L'app n'affiche rien",
  'error.appCrashed': "L'app a planté",
  'error.reloadFailed': 'Le rechargement a échoué',
  'error.unexpected': 'Erreur inattendue',
  'errorHint.prerequisites': 'Obtenez ce qui manque ci-dessous, puis redémarrez.',
  'errorHint.emulatorFailed': 'Lisez les lignes ci-dessous, puis réessayez. Le serveur manque peut-être de mémoire.',
  'errorHint.bootTimeout': 'Le serveur est sans doute occupé. Réessayez dans un moment.',
  'errorHint.emulatorLost': "L'émulateur s'est terminé seul, souvent par manque de mémoire. Redémarrez-le.",
  'errorHint.installFailed': 'Corrigez la cause ci-dessous, puis réessayez.',
  'errorHint.buildFailed': 'Corrigez la cause ci-dessous, puis recompilez.',
  'errorHint.launchTimeout': "L'app a été installée mais n'a affiché aucun écran en 10 minutes. Rouvrez-la.",
  'errorHint.appCrashed': "Corrigez la cause ci-dessous si elle vient de votre code, puis rouvrez l'app.",
  'errorHint.reloadFailed': "L'app ne s'est pas rechargée en 30 secondes. Rechargez, ou recompilez si cela persiste.",
  'errorHint.unexpected': "Réessayez. Si cela persiste, redémarrez l'extension.",
  'need.title': "Nécessaire pour lancer l'app",
  'need.allGood': 'Tout le nécessaire est là.',
  'need.kvm': "L'accélération matérielle (KVM) n'est pas accessible. Lancez cette commande, puis ouvrez une nouvelle session sur le serveur.",
  'need.emulator': "L'émulateur Android n'est pas installé.",
  'need.image': "L'image système Android 15 n'est pas installée (environ 2 Go).",
  'need.platformTools': 'Les outils Android (adb) ne sont pas installés.',
  'need.jdk': 'Aucun JDK 17 ou plus récent avec javac.',
  'need.xcb': "La bibliothèque libX11-xcb, utilisée par l'émulateur, est absente. Le téléchargement prend quelques secondes et reste dans le dossier de l'extension.",
  'need.php': "PHP n'est pas installé.",
  'need.composer': "Composer n'est pas installé.",
  'need.phpVersion': "L'app est verrouillée sur PHP {locked}, le serveur a PHP {installed}. Installez PHP {locked}, ou passez l'app en PHP {installed} : cela modifie nativephp.lock, suivi par git.",
  'need.dependencies': 'Les dépendances Composer ne sont pas installées.',
  'need.env': "L'app n'a pas de fichier .env.",
  'need.download': 'Télécharger',
  'need.downloading': 'Téléchargement…',
  'need.downloadFailed': 'Le téléchargement a échoué : {message}',
  'copy': 'Copier',
  'copied': 'Copié',
  'copyLabel': 'Copier la commande : {command}',
  'log.build': 'Journal de compilation',
  'log.app': "Journal de l'app",
  'log.crashes': 'Plantages récents',
  'log.lines': 'Dernières lignes',
  'log.empty': "Rien pour l'instant.",
};

export const DICTIONARIES = { en, fr } as const;
export type Locale = keyof typeof DICTIONARIES;
export type MessageKey = keyof typeof en;
export type MessageParams = Record<string, string | number>;

const isLocale = (tag: string): tag is Locale => Object.hasOwn(DICTIONARIES, tag);

/** Exact tag first, then its base language (`fr-CA` → `fr`), else English. */
export const resolveLocale = (tag: string | null | undefined): Locale => {
  const normalized = (tag ?? '').trim().toLowerCase();
  if (isLocale(normalized)) return normalized;
  const base = normalized.split('-')[0] ?? '';
  return isLocale(base) ? base : 'en';
};

let current: Locale = 'en';

export const setLocale = (tag: string | null | undefined): Locale => {
  current = resolveLocale(tag);
  return current;
};

export const t = (key: MessageKey, params: MessageParams = {}): string =>
  DICTIONARIES[current][key].replace(/\{(\w+)\}/g, (placeholder, name: string) => String(params[name] ?? placeholder));

/** Hour and minute on 24 hours: short enough for a 320 px bar in every language. */
export const clockTime = (at: number): string => new Intl.DateTimeFormat(current, { hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).format(at);

/** `2:05`, for a step in progress. */
export const elapsed = (ms: number): string => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};
