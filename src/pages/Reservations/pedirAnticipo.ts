/**
 * hz:0e9fdf20:D1 · «Pedir anticipo» no se ofrece mientras el cliente no lo pueda pagar en la página de reservas y la caja no avise que ya
 * lo trae. Sólo esconde el botón de la ficha y el interruptor al crear la cita; un anticipo que ya exista se ve y se contesta igual.
 * Se prende poniéndolo en `true`, cuando esas dos estén publicadas.
 */
export const SE_PUEDE_PEDIR_ANTICIPO: boolean = false
