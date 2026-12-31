/**
 * Una parte enmascarada: al menos tres `*` y como mucho dos caracteres visibles a cada lado. El dominio puede conservar su
 * sufijo (`.com`, `.com.mx`), pero no otra etiqueta: `j***@d***.empresa.com` revelaría la empresa.
 */
const MASKED_EMAIL = /^[^\s@*]{0,2}\*{3,}[^\s@*]{0,2}@[^\s@*.]{0,2}\*{3,}[^\s@*.]{0,2}(?:\.[a-z]{2,3})?\.[a-z0-9-]{2,24}$/i;

/**
 * `true` si el valor tiene la forma enmascarada de §12.1 (`j***@d***.com`).
 *
 * Es una lista de lo permitido, no una búsqueda de «direcciones completas»: así también se rechazan las enmascaradas a medias
 * (`juan.perez@d***.com`, `j***@empresa.com`), los nombres con dirección y los teléfonos. §12 solo define la máscara del
 * correo; un canal nuevo necesita que el contrato defina la suya, y hasta entonces su destinatario no se muestra.
 */
export function isMaskedRecipient(value: string): boolean {
  return MASKED_EMAIL.test(value);
}
