/* ---------------------------- Bienvenida --------------------------- */

function welcomeView() {
  return (
    '<section class="welcome">' +
    logoMark('welcome-logo') +
    '<h1>Evaluación Prácticas</h1>' +
    '<button type="button" class="btn primary lg welcome-cta" data-action="add-student">' + icon('plus') + 'Añadir el primer alumno</button>' +
    '</section>'
  );
}

