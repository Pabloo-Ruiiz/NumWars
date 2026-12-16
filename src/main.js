import './styles/index.css'
import { mountTraining } from './views/training.js'

// De momento no hay router: se muestra directamente la página de entrenamiento.
mountTraining(document.querySelector('#app'))
