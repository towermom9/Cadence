import type { SupportedLocale } from "../types";

export interface DiscordCommandLocalization {
  name?: Record<string, string>;
  description: Record<string, string>;
}

const makeEs = (
  es: string,
  ja: string,
  id: string,
  de: string,
  fr: string,
  es419?: string
): DiscordCommandLocalization => ({
  description: {
    "es-ES": es,
    "es-419": es419 ?? es,
    ja,
    id,
    de,
    fr,
  },
});

export const DISCORD_COMMAND_LOCALIZATIONS: Record<string, DiscordCommandLocalization> = {
  play: makeEs(
    "Reproduce una cancion o lista desde YouTube, Spotify, Deezer, SoundCloud o URL",
    "YouTube、Spotify、Deezer、SoundCloud、URLから曲やプレイリストを再生",
    "Putar lagu atau playlist dari YouTube, Spotify, Deezer, SoundCloud, atau URL",
    "Spielt einen Song oder eine Playlist von YouTube, Spotify, Deezer, SoundCloud oder URL",
    "Lit un titre ou une playlist depuis YouTube, Spotify, Deezer, SoundCloud ou une URL"
  ),
  playnow: makeEs(
    "Inserta una cancion al inicio de la cola y la reproduce de inmediato",
    "曲をキューの先頭に追加してすぐに再生します",
    "Masukkan lagu di awal antrean dan langsung putar",
    "Fuegt einen Song vorne in die Warteschlange ein und spielt ihn sofort ab",
    "Insere un titre en tete de file et le lit immediatement"
  ),
  playnext: makeEs(
    "Agrega una cancion o lista para sonar justo despues de la pista actual",
    "現在の曲の次に再生されるよう曲やプレイリストをキューに追加",
    "Antrekan lagu atau playlist untuk diputar tepat setelah lagu saat ini",
    "Reiht einen Song oder eine Playlist direkt nach dem aktuellen Titel ein",
    "Ajoute un titre ou une playlist juste apres le morceau actuel"
  ),
  search: makeEs(
    "Busca pistas y elige cual reproducir",
    "曲を検索して再生するトラックを選択します",
    "Cari lagu dan pilih salah satu untuk diputar",
    "Sucht nach Titeln und laesst dich einen zum Abspielen auswaehlen",
    "Recherche des titres et permet d'en choisir un a lire"
  ),
  pause: makeEs(
    "Pausa la reproduccion",
    "再生を一時停止します",
    "Jeda pemutaran",
    "Pausiert die Wiedergabe",
    "Met la lecture en pause"
  ),
  resume: makeEs(
    "Reanuda la reproduccion",
    "再生を再開します",
    "Lanjutkan pemutaran",
    "Setzt die Wiedergabe fort",
    "Reprend la lecture"
  ),
  skip: makeEs(
    "Salta la pista actual o avanza varias posiciones",
    "現在の曲をスキップ、または複数曲先へ進みます",
    "Lewati lagu saat ini atau lompat beberapa lagu ke depan",
    "Ueberspringt den aktuellen Titel oder springt mehrere weiter",
    "Passe le titre actuel ou avance de plusieurs titres"
  ),
  back: makeEs(
    "Reproduce la pista anterior",
    "前の曲を再生します",
    "Putar lagu sebelumnya",
    "Spielt den vorherigen Titel ab",
    "Lit le titre precedent"
  ),
  seek: makeEs(
    "Salta a un segundo especifico de la pista",
    "指定した秒数にシークします",
    "Lompat ke detik tertentu pada lagu",
    "Springt zu einem Zeitstempel in Sekunden",
    "Se deplace a une position en secondes"
  ),
  stop: makeEs(
    "Detiene la reproduccion y sale del canal de voz",
    "再生を停止してボイスチャンネルから切断します",
    "Hentikan pemutaran dan keluar dari saluran suara",
    "Stoppt die Wiedergabe und verlaesst den Sprachkanal",
    "Arrete la lecture et quitte le salon vocal"
  ),
  queue: makeEs(
    "Muestra la cola de musica actual",
    "現在の再生キューを表示します",
    "Tampilkan antrean musik saat ini",
    "Zeigt die aktuelle Musik-Warteschlange an",
    "Affiche la file d'attente actuelle"
  ),
  related: makeEs(
    "Muestra canciones relacionadas con la pista actual para agregarlas",
    "現在の曲に関連する曲を表示してキューに追加します",
    "Tampilkan lagu terkait dengan lagu saat ini untuk ditambahkan ke antrean",
    "Zeigt aehnliche Songs zum aktuellen Titel zum Einreihen an",
    "Affiche des titres similaires au morceau actuel a ajouter a la file"
  ),
  nowplaying: makeEs(
    "Muestra la pista que esta sonando ahora",
    "現在再生中の曲を表示します",
    "Tampilkan lagu yang sedang diputar",
    "Zeigt den aktuell laufenden Titel an",
    "Affiche le titre en cours de lecture"
  ),
  volume: makeEs(
    "Ajusta el volumen del reproductor (0 - 100%)",
    "音量を調整します (0 - 100%)",
    "Atur volume pemutar (0 - 100%)",
    "Stellt die Lautstaerke des Players ein (0 - 100%)",
    "Regle le volume du lecteur (0 - 100%)"
  ),
  loop: makeEs(
    "Establece el modo de repeticion",
    "リピートモードを設定します",
    "Atur mode pengulangan",
    "Legt den Wiederholungsmodus fest",
    "Definit le mode de repetition"
  ),
  connect: makeEs(
    "Conecta Cadence a tu canal de voz",
    "Cadenceをあなたのボイスチャンネルに接続します",
    "Sambungkan Cadence ke saluran suara Anda",
    "Verbindet Cadence mit deinem Sprachkanal",
    "Connecte Cadence a votre salon vocal"
  ),
  replay: makeEs(
    "Reinicia la pista actual desde el principio",
    "現在の曲を最初から再生し直します",
    "Ulangi lagu saat ini dari awal",
    "Startet den aktuellen Titel von vorne",
    "Relance le titre actuel depuis le debut"
  ),
  skipto: makeEs(
    "Salta directamente a una posicion de la cola",
    "キュー内の指定した位置へ直接移動します",
    "Lompat langsung ke posisi tertentu di antrean",
    "Springt direkt zu einer Position in der Warteschlange",
    "Saute directement a une position dans la file"
  ),
  forward: makeEs(
    "Adelanta la pista actual",
    "現在の曲を早送りします",
    "Percepat lagu saat ini ke depan",
    "Spult den aktuellen Titel vor",
    "Avance rapidement dans le titre actuel"
  ),
  rewind: makeEs(
    "Retrocede la pista actual",
    "現在の曲を巻き戻します",
    "Mundurkan lagu saat ini",
    "Spult den aktuellen Titel zurueck",
    "Recule dans le titre actuel"
  ),
  move: makeEs(
    "Mueve una pista en la cola a otra posicion",
    "キュー内の曲を別の位置へ移動します",
    "Pindahkan lagu di antrean ke posisi lain",
    "Verschiebt einen Titel an eine andere Position",
    "Deplace un titre vers une autre position dans la file"
  ),
  swap: makeEs(
    "Intercambia dos pistas en la cola",
    "キュー内の2つの曲を入れ替えます",
    "Tukar posisi dua lagu di antrean",
    "Tauscht zwei Titel in der Warteschlange",
    "Echange deux titres dans la file d'attente"
  ),
  history: makeEs(
    "Muestra las pistas reproducidas recientemente en esta sesion",
    "このセッションで最近再生した曲を表示します",
    "Tampilkan lagu yang baru diputar di sesi ini",
    "Zeigt kuerzlich gespielte Titel dieser Sitzung an",
    "Affiche les titres joues recemment dans cette session"
  ),
  grab: makeEs(
    "Envia la pista actual a tus mensajes directos",
    "現在再生中の曲をDMに送信します",
    "Kirim lagu yang sedang diputar ke DM Anda",
    "Sendet den aktuellen Titel per Direktnachricht",
    "Envoie le titre actuel dans vos messages prives"
  ),
  shuffle: makeEs(
    "Mezcla aleatoriamente la cola",
    "キューをシャッフルします",
    "Acak urutan antrean berikutnya",
    "Mischt die kommende Warteschlange",
    "Melange la file d'attente"
  ),
  remove: makeEs(
    "Elimina una pista de la cola por su posicion",
    "指定した位置の曲をキューから削除します",
    "Hapus lagu dari antrean berdasarkan posisi",
    "Entfernt einen Titel anhand seiner Position aus der Warteschlange",
    "Retire un titre de la file par sa position"
  ),
  clear: makeEs(
    "Limpia todas las proximas pistas de la cola",
    "キューの待機中の曲をすべて削除します",
    "Hapus semua lagu berikutnya dari antrean",
    "Leert alle kommenden Titel in der Warteschlange",
    "Vide tous les prochains titres de la file"
  ),
  autoplay: makeEs(
    "Activa o desactiva la reproduccion automatica recomendada",
    "おすすめ曲の自動再生を切り替えます",
    "Aktifkan atau nonaktifkan putar otomatis lagu serupa",
    "Schaltet automatische Song-Empfehlungen um",
    "Active ou desactive la lecture automatique"
  ),
  filter: makeEs(
    "Aplica un preajuste de filtro de audio",
    "オーディオフィルタープリセットを適用します",
    "Terapkan preset filter audio",
    "Wendet ein Audiofilter-Preset an",
    "Applique un prereglege de filtre audio"
  ),
  speed: makeEs(
    "Ajusta la velocidad de reproduccion (0.5x - 2.0x)",
    "再生速度を調整します (0.5x - 2.0x)",
    "Atur kecepatan pemutaran (0.5x - 2.0x)",
    "Passt die Wiedergabegeschwindigkeit an (0.5x - 2.0x)",
    "Regle la vitesse de lecture (0.5x - 2.0x)"
  ),
  pitch: makeEs(
    "Ajusta el tono de reproduccion (0.5x - 2.0x)",
    "再生ピッチを調整します (0.5x - 2.0x)",
    "Atur nada (pitch) pemutaran (0.5x - 2.0x)",
    "Passt die Tonhoehe an (0.5x - 2.0x)",
    "Regle la hauteur du son (0.5x - 2.0x)"
  ),
  cleareffect: makeEs(
    "Restablece todos los filtros, velocidad y tono",
    "すべてのフィルター、速度、ピッチをリセットします",
    "Reset semua filter audio, kecepatan, dan pitch",
    "Setzt alle Filter, Geschwindigkeit und Tonhoehe zurueck",
    "Reinitialise tous les filtres, la vitesse et la hauteur"
  ),
  sleeptimer: makeEs(
    "Configura o cancela un temporizador para pausar o desconectar",
    "再生停止や切断のスリープタイマーを設定・解除します",
    "Atur atau batalkan pengatur waktu tidur untuk jeda atau putus",
    "Setzt oder stoppt einen Sleep-Timer zum Pausieren oder Trennen",
    "Configure ou annule une minuterie de veille"
  ),
  lyrics: makeEs(
    "Obtiene la letra de la pista actual",
    "現在再生中の曲の歌詞を取得します",
    "Ambil lirik untuk lagu saat ini",
    "Laedt den Songtext des aktuellen Titels",
    "Recupere les paroles du titre actuel"
  ),
  playlist: makeEs(
    "Gestiona tus listas de reproduccion personales",
    "個人プレイリストを管理します",
    "Kelola playlist pribadi Anda",
    "Verwaltet deine persoenlichen Playlists",
    "Gere vos playlists personnelles"
  ),
  community: makeEs(
    "Gestiona y reproduce listas comunitarias compartidas del servidor",
    "サーバー共有のコミュニティプレイリストを管理・再生します",
    "Kelola dan putar playlist komunitas bersama di server",
    "Verwaltet und spielt geteilte Community-Playlists des Servers",
    "Gere et lit les playlists communautaires du serveur"
  ),
  wrapped: makeEs(
    "Muestra tus estadisticas personales o del servidor y tarjeta Wrapped",
    "個人やサーバーの再生統計とWrapped画像を表示します",
    "Lihat statistik pribadi atau server dan kartu PNG Wrapped",
    "Zeigt persoenliche oder Server-Statistiken und Wrapped-Karte",
    "Affiche vos stats personnelles ou du serveur et la carte Wrapped"
  ),
  restore: makeEs(
    "Restaura la ultima sesion de cola guardada en este servidor",
    "このサーバーで最後に保存されたキューを復元します",
    "Pulihkan sesi antrean terakhir yang tersimpan di server ini",
    "Stellt die letzte gespeicherte Warteschlange wieder her",
    "Restaure la derniere file d'attente sauvegardee"
  ),
  settings: makeEs(
    "Configura los ajustes del servidor (requiere Gestionar Servidor)",
    "サーバー設定を変更します (サーバー管理権限が必要)",
    "Atur pengaturan server (perlu izin Kelola Server)",
    "Konfiguriert Server-Einstellungen (Server verwalten noetig)",
    "Configure les parametres du serveur (Gerer le serveur requis)"
  ),
  dashboard: makeEs(
    "Obtiene el enlace al panel web de Cadence",
    "CadenceのWebダッシュボードへのリンクを表示します",
    "Dapatkan tautan ke dasbor web Cadence",
    "Sendet den Link zum Cadence-Webdashboard",
    "Obtient le lien vers le tableau de bord web Cadence"
  ),
  help: makeEs(
    "Muestra todos los comandos y controles de Cadence",
    "Cadenceの全コマンドと操作方法を表示します",
    "Tampilkan semua perintah dan kontrol Cadence",
    "Zeigt alle Cadence-Befehle und Steuerungen an",
    "Affiche toutes les commandes et controles de Cadence"
  ),
  ping: makeEs(
    "Comprueba la latencia del bot y de Lavalink",
    "ボットとLavalinkのレイテンシを確認します",
    "Periksa latensi bot dan Lavalink",
    "Prueft die Latenz von Bot und Lavalink",
    "Verifie la latence du bot et de Lavalink"
  ),
  removedupes: makeEs(
    "Elimina pistas duplicadas de la cola",
    "キュー内の重複した曲を削除します",
    "Hapus lagu duplikat dari antrean",
    "Entfernt doppelte Titel aus der Warteschlange",
    "Supprime les titres en double de la file"
  ),
  leavecleanup: makeEs(
    "Elimina de la cola las pistas de usuarios que salieron del canal de voz",
    "ボイスチャンネルから退出した人の曲をキューから削除します",
    "Hapus lagu yang diminta pengguna yang sudah keluar dari saluran suara",
    "Entfernt Titel von Nutzern, die den Sprachkanal verlassen haben",
    "Retire les titres des membres ayant quitte le salon vocal"
  ),
  removerange: makeEs(
    "Elimina un rango de pistas de la cola",
    "指定した範囲の曲をキューから削除します",
    "Hapus rentang lagu dari antrean",
    "Entfernt einen Bereich von Titeln aus der Warteschlange",
    "Supprime une plage de titres de la file"
  ),
  reverse: makeEs(
    "Invierte el orden de la cola",
    "キューの再生順を反転します",
    "Balikkan urutan lagu di antrean",
    "Kehrt die Reihenfolge der Warteschlange um",
    "Inverse l'ordre de la file d'attente"
  ),
  bump: makeEs(
    "Mueve una pista de la cola al siguiente puesto",
    "キュー内の曲を次に再生される位置へ移動します",
    "Naikkan lagu di antrean ke urutan paling berikutnya",
    "Zieht einen Titel ganz nach vorne in die Warteschlange",
    "Place un titre en tete des prochains morceaux"
  ),
  eq: makeEs(
    "Ajusta el ecualizador de 15 bandas o usa un preajuste",
    "15バンドイコライザーまたはプリセットを調整します",
    "Atur equalizer 15-band atau pilih preset",
    "Steuert den 15-Band-Equalizer oder ein Preset",
    "Regle l'egaliseur 15 bandes ou un prereglege"
  ),
  radio: makeEs(
    "Reproduce una estacion de radio en vivo o URL de transmision",
    "ライブのラジオ局またはストリームURLを再生します",
    "Putar stasiun radio langsung atau URL stream",
    "Spielt einen Live-Radiosender oder eine Stream-URL ab",
    "Lit une station de radio en direct ou une URL de flux"
  ),
  quiz: makeEs(
    "Inicia un juego de adivinanzas musicales en el canal de voz",
    "ボイスチャンネルで音楽クイズゲームを開始します",
    "Mulai permainan kuis tebak lagu di saluran suara",
    "Startet ein Musik-Quiz im Sprachkanal",
    "Lance un quiz musical dans le salon vocal"
  ),
  whoknows: makeEs(
    "Muestra quien escucha mas a un artista en este servidor",
    "このサーバーで特定のアーティストを最も聴いている人を表示します",
    "Lihat siapa yang paling sering memutar artis tertentu di server ini",
    "Zeigt, wer einen Kuenstler auf diesem Server am meisten hoert",
    "Montre qui ecoute le plus un artiste sur ce serveur"
  ),
  leaderboard: makeEs(
    "Muestra la tabla de clasificacion de escucha del servidor",
    "サーバーの再生ランキングを表示します",
    "Tampilkan papan peringkat pendengar di server ini",
    "Zeigt die Hoer-Bestenliste dieses Servers an",
    "Affiche le classement d'ecoute du serveur"
  ),
  tts: makeEs(
    "Lee un mensaje corto en voz alta en el canal de voz",
    "短いメッセージをボイスチャンネルで読み上げます",
    "Bacakan pesan singkat dengan suara di saluran suara",
    "Liest eine kurze Nachricht im Sprachkanal vor",
    "Lit un court message a voix haute dans le salon vocal"
  ),
};

type ResolvedDiscordLocale = Exclude<SupportedLocale, "auto">;

function mapRawDiscordLocale(raw?: string | null): ResolvedDiscordLocale | null {
  if (!raw) return null;
  const norm = raw.trim().toLowerCase();
  if (!norm) return null;
  if (norm === "es-es" || norm === "es-419" || norm.startsWith("es")) return "es";
  if (norm === "ja" || norm.startsWith("ja-")) return "ja";
  if (norm === "id" || norm.startsWith("id-")) return "id";
  if (norm === "de" || norm.startsWith("de-")) return "de";
  if (norm === "fr" || norm.startsWith("fr-")) return "fr";
  if (norm === "en" || norm.startsWith("en-")) return "en";
  return null;
}

export function resolveDiscordLocale(
  interactionLocale?: string | null,
  guildLocale?: string | null
): SupportedLocale {
  return mapRawDiscordLocale(interactionLocale) ?? mapRawDiscordLocale(guildLocale) ?? "en";
}

const DISCORD_STRINGS: Record<ResolvedDiscordLocale, Record<string, string>> = {
  en: {
    queued: "Queued **{title}**.",
    queued_next: "Queued **{title}** to play next.",
    queued_playlist: "Queued **{count}** tracks from **{name}**.",
    skipped: "Skipped to the next track.",
    paused: "Playback paused.",
    resumed: "Playback resumed.",
    stopped: "Stopped playback and left the voice channel.",
    no_voice: "Join a voice channel first.",
    no_permission: "You do not have permission to run this command.",
    nothing_playing: "Nothing is currently playing.",
    queue_empty: "The queue is empty.",
    removed_dupes: "Removed **{count}** duplicate track(s) from the queue.",
    leave_cleanup: "Removed **{count}** track(s) from members who left the voice channel.",
    removed_range: "Removed **{count}** track(s) (positions {start}-{end}).",
    queue_reversed: "Reversed **{count}** track(s) in the queue.",
    bumped: "Moved **{title}** to play next.",
    eq_updated: "Equalizer updated ({preset}).",
    eq_reset: "Equalizer reset to flat.",
    radio_started: "Now tuning into **{name}**.",
    radio_not_found: "Radio station not found. Pick a built-in station or provide a valid stream URL.",
    tts_sent: "Speaking your message in voice chat.",
    tts_disabled: "TTS announcements are disabled on this server.",
    tts_empty: "Please provide text to speak.",
    whoknows_empty: "No listening history found for **{artist}** in this server yet.",
    leaderboard_empty: "No listening history found for this server yet.",
    quiz_started: "Music quiz started! Guess the song or artist in chat.",
    quiz_ended: "Music quiz ended.",
    channel_restricted: "Music commands are restricted in this channel.",
    sponsorblock_skipped: "Skipped **{segment}** segment automatically.",
  },
  es: {
    queued: "Agregado **{title}** a la cola.",
    queued_next: "Agregado **{title}** para sonar a continuacion.",
    queued_playlist: "Se agregaron **{count}** pistas de **{name}**.",
    skipped: "Pista saltada.",
    paused: "Reproduccion en pausa.",
    resumed: "Reproduccion reanudada.",
    stopped: "Reproduccion detenida y salida del canal de voz.",
    no_voice: "Unete primero a un canal de voz.",
    no_permission: "No tienes permiso para usar este comando.",
    nothing_playing: "No hay nada reproduciendose ahora.",
    queue_empty: "La cola esta vacia.",
    removed_dupes: "Se eliminaron **{count}** pista(s) duplicada(s) de la cola.",
    leave_cleanup: "Se eliminaron **{count}** pista(s) de usuarios que salieron del canal de voz.",
    removed_range: "Se eliminaron **{count}** pista(s) (posiciones {start}-{end}).",
    queue_reversed: "Se invirtieron **{count}** pista(s) en la cola.",
    bumped: "**{title}** movido al siguiente puesto.",
    eq_updated: "Ecualizador actualizado ({preset}).",
    eq_reset: "Ecualizador restablecido a plano.",
    radio_started: "Sintonizando **{name}**.",
    radio_not_found: "Estacion de radio no encontrada. Elige una disponible o usa una URL valida.",
    tts_sent: "Leyendo tu mensaje en el canal de voz.",
    tts_disabled: "Los anuncios TTS estan desactivados en este servidor.",
    tts_empty: "Escribe un texto para leer en voz alta.",
    whoknows_empty: "Aun no hay historial para **{artist}** en este servidor.",
    leaderboard_empty: "Aun no hay historial de escucha en este servidor.",
    quiz_started: "Inicio el quiz musical! Adivina la cancion o el artista en el chat.",
    quiz_ended: "El quiz musical ha terminado.",
    channel_restricted: "Los comandos de musica estan restringidos en este canal.",
    sponsorblock_skipped: "Se salto el segmento **{segment}** automaticamente.",
  },
  ja: {
    queued: "**{title}** をキューに追加しました。",
    queued_next: "**{title}** を次に再生するよう追加しました。",
    queued_playlist: "**{name}** から **{count}** 曲をキューに追加しました。",
    skipped: "次の曲へスキップしました。",
    paused: "再生を一時停止しました。",
    resumed: "再生を再開しました。",
    stopped: "再生を停止し、ボイスチャンネルから切断しました。",
    no_voice: "先にボイスチャンネルに参加してください。",
    no_permission: "このコマンドを実行する権限がありません。",
    nothing_playing: "現在再生中の曲はありません。",
    queue_empty: "キューは空です。",
    removed_dupes: "重複した **{count}** 曲をキューから削除しました。",
    leave_cleanup: "退出済みメンバーの **{count}** 曲をキューから削除しました。",
    removed_range: "**{count}** 曲 (位置 {start}-{end}) を削除しました。",
    queue_reversed: "キュー内の **{count}** 曲の順番を反転しました。",
    bumped: "**{title}** を次に再生する位置へ移動しました。",
    eq_updated: "イコライザーを更新しました ({preset})。",
    eq_reset: "イコライザーをフラットに戻しました。",
    radio_started: "**{name}** を受信しています。",
    radio_not_found: "ラジオ局が見つかりませんでした。一覧から選ぶか有効なストリームURLを指定してください。",
    tts_sent: "メッセージをボイスチャットで読み上げています。",
    tts_disabled: "このサーバーではTTS読み上げが無効です。",
    tts_empty: "読み上げるテキストを入力してください。",
    whoknows_empty: "このサーバーにはまだ **{artist}** の再生履歴がありません。",
    leaderboard_empty: "このサーバーにはまだ再生履歴がありません。",
    quiz_started: "音楽クイズ開始! チャットで曲名かアーティスト名を当ててください。",
    quiz_ended: "音楽クイズが終了しました。",
    channel_restricted: "このチャンネルでは音楽コマンドが制限されています。",
    sponsorblock_skipped: "**{segment}** 区間を自動スキップしました。",
  },
  id: {
    queued: "**{title}** ditambahkan ke antrean.",
    queued_next: "**{title}** ditambahkan untuk diputar berikutnya.",
    queued_playlist: "**{count}** lagu dari **{name}** ditambahkan ke antrean.",
    skipped: "Berpindah ke lagu berikutnya.",
    paused: "Pemutaran dijeda.",
    resumed: "Pemutaran dilanjutkan.",
    stopped: "Pemutaran dihentikan dan keluar dari saluran suara.",
    no_voice: "Masuk ke saluran suara terlebih dahulu.",
    no_permission: "Anda tidak memiliki izin untuk menjalankan perintah ini.",
    nothing_playing: "Tidak ada lagu yang sedang diputar.",
    queue_empty: "Antrean kosong.",
    removed_dupes: "**{count}** lagu duplikat dihapus dari antrean.",
    leave_cleanup: "**{count}** lagu dari anggota yang sudah keluar dihapus.",
    removed_range: "**{count}** lagu dihapus (posisi {start}-{end}).",
    queue_reversed: "Urutan **{count}** lagu di antrean dibalik.",
    bumped: "**{title}** dipindahkan ke antrean berikutnya.",
    eq_updated: "Equalizer diperbarui ({preset}).",
    eq_reset: "Equalizer direset ke datar.",
    radio_started: "Menyiarkan **{name}**.",
    radio_not_found: "Stasiun radio tidak ditemukan. Pilih stasiun bawaan atau masukkan URL stream yang valid.",
    tts_sent: "Membacakan pesan Anda di obrolan suara.",
    tts_disabled: "Pengumuman TTS dinonaktifkan di server ini.",
    tts_empty: "Masukkan teks yang ingin dibacakan.",
    whoknows_empty: "Belum ada riwayat mendengarkan **{artist}** di server ini.",
    leaderboard_empty: "Belum ada riwayat mendengarkan di server ini.",
    quiz_started: "Kuis musik dimulai! Tebak judul lagu atau artis di chat.",
    quiz_ended: "Kuis musik selesai.",
    channel_restricted: "Perintah musik dibatasi di saluran ini.",
    sponsorblock_skipped: "Segmen **{segment}** dilewati secara otomatis.",
  },
  de: {
    queued: "**{title}** zur Warteschlange hinzugefuegt.",
    queued_next: "**{title}** als naechsten Titel eingereiht.",
    queued_playlist: "**{count}** Titel aus **{name}** eingereiht.",
    skipped: "Zum naechsten Titel gesprungen.",
    paused: "Wiedergabe pausiert.",
    resumed: "Wiedergabe fortgesetzt.",
    stopped: "Wiedergabe gestoppt und Sprachkanal verlassen.",
    no_voice: "Tritt zuerst einem Sprachkanal bei.",
    no_permission: "Du hast keine Berechtigung fuer diesen Befehl.",
    nothing_playing: "Es laeuft gerade kein Titel.",
    queue_empty: "Die Warteschlange ist leer.",
    removed_dupes: "**{count}** doppelte(n) Titel entfernt.",
    leave_cleanup: "**{count}** Titel von verlassenen Mitgliedern entfernt.",
    removed_range: "**{count}** Titel entfernt (Positionen {start}-{end}).",
    queue_reversed: "**{count}** Titel in der Warteschlange umgekehrt.",
    bumped: "**{title}** nach vorne gezogen.",
    eq_updated: "Equalizer aktualisiert ({preset}).",
    eq_reset: "Equalizer zurueckgesetzt.",
    radio_started: "Spiele jetzt **{name}**.",
    radio_not_found: "Radiosender nicht gefunden. Waehle einen Sender oder gib eine gueltige Stream-URL an.",
    tts_sent: "Nachricht wird im Sprachkanal vorgelesen.",
    tts_disabled: "TTS-Ansagen sind auf diesem Server deaktiviert.",
    tts_empty: "Bitte gib einen Text zum Vorlesen an.",
    whoknows_empty: "Noch kein Hoerverlauf fuer **{artist}** auf diesem Server.",
    leaderboard_empty: "Noch kein Hoerverlauf auf diesem Server vorhanden.",
    quiz_started: "Musik-Quiz gestartet! Rate Song oder Kuenstler im Chat.",
    quiz_ended: "Musik-Quiz beendet.",
    channel_restricted: "Musikbefehle sind in diesem Kanal eingeschraenkt.",
    sponsorblock_skipped: "Abschnitt **{segment}** automatisch uebersprungen.",
  },
  fr: {
    queued: "**{title}** ajoute a la file.",
    queued_next: "**{title}** ajoute en prochain titre.",
    queued_playlist: "**{count}** titres de **{name}** ajoutes a la file.",
    skipped: "Passe au titre suivant.",
    paused: "Lecture mise en pause.",
    resumed: "Lecture reprise.",
    stopped: "Lecture arretee et salon vocal quitte.",
    no_voice: "Rejoignez d'abord un salon vocal.",
    no_permission: "Vous n'avez pas la permission d'executer cette commande.",
    nothing_playing: "Aucun titre en cours de lecture.",
    queue_empty: "La file d'attente est vide.",
    removed_dupes: "**{count}** doublon(s) retire(s) de la file.",
    leave_cleanup: "**{count}** titre(s) de membres partis retires.",
    removed_range: "**{count}** titre(s) retire(s) (positions {start}-{end}).",
    queue_reversed: "**{count}** titre(s) inverse(s) dans la file.",
    bumped: "**{title}** place en prochain titre.",
    eq_updated: "Egaliseur mis a jour ({preset}).",
    eq_reset: "Egaliseur reinitialise a plat.",
    radio_started: "Ecoute de **{name}** en cours.",
    radio_not_found: "Station introuvable. Choisissez une station integree ou une URL de flux valide.",
    tts_sent: "Lecture de votre message dans le salon vocal.",
    tts_disabled: "Les annonces TTS sont desactivees sur ce serveur.",
    tts_empty: "Veuillez fournir un texte a lire.",
    whoknows_empty: "Aucun historique pour **{artist}** sur ce serveur.",
    leaderboard_empty: "Aucun historique d'ecoute sur ce serveur.",
    quiz_started: "Quiz musical lance ! Devinez le titre ou l'artiste dans le chat.",
    quiz_ended: "Quiz musical termine.",
    channel_restricted: "Les commandes musicales sont restreintes dans ce salon.",
    sponsorblock_skipped: "Segment **{segment}** ignore automatiquement.",
  },
};

export function dt(
  locale: SupportedLocale,
  key: string,
  vars?: Record<string, string | number>
): string {
  const resolved: ResolvedDiscordLocale = locale === "auto" ? "en" : locale;
  const template = DISCORD_STRINGS[resolved]?.[key] ?? DISCORD_STRINGS.en[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_match, k: string) =>
    k in vars ? String(vars[k]) : `{${k}}`
  );
}
