/** `<1 carácter>***@<1 carácter>***.<última etiqueta del dominio>`: tres asteriscos justos y una sola etiqueta, de 2 a 63 letras. */
const MASKED_EMAIL = /^[^\s@*\p{C}]\*{3}@[\p{L}\p{N}]\*{3}\.\p{L}{2,63}$/u;

/**
 * `true` si el valor tiene exactamente el formato enmascarado de §12.1 (`j***@d***.com`, `a***@e***.mx`).
 *
 * Es una lista de lo permitido, no una búsqueda de «direcciones completas»: así también se rechazan las enmascaradas a medias
 * (`juan.perez@d***.com`, `j***@empresa.com`, `j***@m***.empresa.com`) y los teléfonos. §12 solo define la máscara del correo; un canal nuevo necesita
 * que el contrato defina la suya, y hasta entonces su destinatario no se muestra.
 */
export function isMaskedRecipient(value: string): boolean {
  return MASKED_EMAIL.test(value);
}
