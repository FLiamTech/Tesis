import { Star } from 'lucide-react'

// Valoración de 1 a 5. Tocar la estrella ya marcada quita la valoración.
export default function Estrellas({ valor, onCambiar, etiqueta, tamano = 'h-7 w-7' }) {
  return (
    <div role="radiogroup" aria-label={etiqueta} className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => {
        const llena = valor != null && n <= valor
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={valor === n}
            aria-label={`${n} ${n === 1 ? 'estrella' : 'estrellas'}`}
            onClick={() => onCambiar(valor === n ? null : n)}
            className="cursor-pointer rounded p-0.5 transition hover:scale-110"
          >
            <Star className={`${tamano} ${llena ? 'fill-amber-400 text-amber-400' : 'text-slate-600'}`} />
          </button>
        )
      })}
    </div>
  )
}
