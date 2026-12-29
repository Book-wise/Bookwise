{{--
    Recordatorio de plan para cuenta degradada (prueba vencida).
    Proyecto: Bookwise-API · sistema A de correo (email._open + email._close).
    Destino en la API: resources/views/email/degraded-plan-nudge.blade.php

    Secuencia: un correo cada 2 días, 3 pasos, un ángulo distinto cada uno.
      paso 1 → el precio y qué se deja de contar
      paso 2 → lo que se perdió (recordatorios, reportes)
      paso 3 → último de la serie, sin presión
    El emisor se detiene si: el estado deja de ser degraded, el negocio activa
    cualquier plan, o se agota el paso 3. Nunca más de uno cada 2 días.

    Variables requeridas:
      string $recipientName
      string $businessName
      int    $step             1 | 2 | 3
      string $planName         'Básico'
      int    $planPriceClp     Precio bruto mensual del plan (IVA incluido)
      int    $used             Reservas creadas esta semana
      int    $limit            Tope semanal (10)
      string $weekResetsAt     Fecha legible del próximo lunes
      string $ctaUrl           Activación con tarjeta (/admin/facturacion/activar)
      string $stopUrl          Baja de estos recordatorios (Ley 19.496 art. 28)
--}}
@php
    $price = '$' . number_format($planPriceClp, 0, ',', '.');

    $copies = [
        1 => [
            'title'    => 'Deja de contar reservas: ' . $planName . ' por ' . $price . ' al mes',
            'subtitle' => 'Inscribes la tarjeta en Webpay y el tope desaparece',
            'lead'     => 'Tu cuenta está en ' . $limit . ' reservas por semana. Con ' . $planName . ' creas las que necesites, vuelven los recordatorios automáticos a tus pacientes y el cupo de profesionales deja de ser el de la prueba.',
            'bullets'  => [
                'Sin tope semanal de reservas',
                'Recordatorios automáticos por correo y WhatsApp',
                $price . ' al mes, IVA incluido, sin contrato mínimo',
            ],
            'cta'      => 'Activar ' . $planName,
            'closing'  => 'Se inscribe la tarjeta una vez y los cobros son automáticos. Puedes cambiar de plan o darte de baja cuando quieras, sin llamar ni escribir.',
        ],
        2 => [
            'title'    => 'Lo que dejaron de recibir tus pacientes',
            'subtitle' => 'Los recordatorios automáticos están en pausa desde el 17',
            'lead'     => 'Cada reserva que se agenda con recordatorio tiene menos ausentismo que una sin aviso. En tu cuenta esos avisos están pausados desde que terminó la prueba.',
            'bullets'  => [
                'Recordatorios por correo y WhatsApp: en pausa',
                'Reportes programados: en pausa',
                'Reservas nuevas: ' . $used . ' de ' . $limit . ' esta semana',
            ],
            'cta'      => 'Activar ' . $planName . ' por ' . $price,
            'closing'  => 'La agenda y las fichas siguen intactas. Lo que se apagó son los avisos y los reportes.',
        ],
        3 => [
            'title'    => 'Último recordatorio sobre tu plan',
            'subtitle' => 'Si no es el momento, no pasa nada',
            'lead'     => 'No te vamos a seguir escribiendo por esto. Tu cuenta queda como está: agenda abierta, datos completos y ' . $limit . ' reservas por semana, que se renuevan el ' . $weekResetsAt . '.',
            'bullets'  => [
                'Tu trabajo no se borra en ningún caso',
                'Puedes activar ' . $planName . ' cualquier día',
                'Este es el último correo de esta serie',
            ],
            'cta'      => 'Ver planes',
            'closing'  => 'Si prefieres que no te escribamos por temas de plan, hay un enlace abajo y no vuelve a llegar.',
        ],
    ];

    $copy = $copies[$step] ?? $copies[3];
@endphp

@include('email._open', ['mailTitle' => $copy['title'], 'mailSubtitle' => $copy['subtitle']])

    <p>Hola <strong>{{ $recipientName }}</strong>,</p>

    <p>{{ $copy['lead'] }}</p>

    @foreach ($copy['bullets'] as $bullet)
        <div class="detail">
            <div class="value">{{ $bullet }}</div>
        </div>
    @endforeach

    <p style="text-align:center;">
        <a class="button" style="display:inline-block;padding:13px 26px;background:#2563eb;color:#ffffff !important;text-decoration:none;font-weight:bold;border-radius:8px;" href="{{ $ctaUrl }}">{{ $copy['cta'] }}</a>
    </p>
    <p>Si el botón no funciona, copia y pega este enlace en tu navegador:</p>
    <p class="link">{{ $ctaUrl }}</p>

    <p>{{ $copy['closing'] }}</p>

    <p class="small">
        Recibes este correo porque tu cuenta {{ $businessName }} está sin plan de pago.
        <a href="{{ $stopUrl }}">No quiero más recordatorios de plan</a>.
    </p>

@include('email._close')
