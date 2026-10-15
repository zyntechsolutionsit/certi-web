// =============================================================================
// CERTI Web — configuración
// =============================================================================
// Estas dos claves NO son secretas. La `anon key` viaja dentro del APK que está
// publicado en Play Store: cualquiera puede extraerla en diez minutos. Nunca
// fue un secreto y la seguridad nunca dependió de ocultarla.
//
// Lo que protege los datos son las políticas RLS y las funciones
// SECURITY DEFINER de Postgres, que comprueban los permisos por dentro. La
// clave `service_role` —esa sí secreta— no aparece aquí ni en la app.
// =============================================================================

window.CERTI_CONFIG = {
    SUPABASE_URL: 'https://xpxlbtwvwoaysvzuvjtm.supabase.co',
    SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhweGxidHd2d29heXN2enV2anRtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE0NDQ4NDYsImV4cCI6MjA4NzAyMDg0Nn0.M-GB9wznqX2QPMgv6Fm87pzc3zi8zxu-8Pq3YmT820Y',

    /** Ficha de la app en Play Store, para el botón de descarga. */
    PLAY_STORE: 'https://play.google.com/store/apps/details?id=com.turnosync.app',

    /** WhatsApp de soporte, el mismo del sitio. */
    WHATSAPP: '593978992169',

};
