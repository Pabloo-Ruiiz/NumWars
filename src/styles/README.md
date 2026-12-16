# src/styles

Hojas de estilo CSS de la aplicación (sistema de diseño de la sección 7 de la propuesta).

- `index.css`: punto de entrada; carga las fuentes (Space Grotesk e Inter, servidas con `@fontsource-variable`) y el resto de hojas globales.
- `tokens.css`: variables CSS (colores de las cuatro facciones, tipografías, espaciado, radios, duraciones).
- `base.css`: reset ligero, tipografía, foco visible y `prefers-reduced-motion`.
- `components.css`: botones (`.btn--primary`, `.btn--secondary`), tarjetas (`.card`) y formularios (`.field`, `.input`, `.select`).
- Una hoja por página (`training.css`, ...) importada desde su vista.
