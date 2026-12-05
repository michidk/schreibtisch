{{- define "schreibtisch.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- define "schreibtisch.fullname" -}}
{{- default (printf "%s-%s" .Release.Name (include "schreibtisch.name" .)) .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- define "schreibtisch.selectorLabels" -}}
app.kubernetes.io/name: {{ include "schreibtisch.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}
{{- define "schreibtisch.labels" -}}
{{ include "schreibtisch.selectorLabels" . }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | quote }}
{{- end -}}
{{- define "schreibtisch.image" -}}
{{- if .Values.image.digest -}}
{{ printf "%s@%s" .Values.image.repository .Values.image.digest }}
{{- else -}}
{{ printf "%s:%s" .Values.image.repository .Values.image.tag }}
{{- end -}}
{{- end -}}
{{- define "schreibtisch.claim" -}}
{{- default (printf "%s-data" (include "schreibtisch.fullname" .)) .Values.persistence.existingClaim -}}
{{- end -}}
