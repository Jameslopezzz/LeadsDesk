<?php
declare(strict_types=1);

namespace LeadsDesk\Controllers;

use LeadsDesk\ApiException;
use LeadsDesk\Context;
use LeadsDesk\Db;
use LeadsDesk\Materials;
use LeadsDesk\Validate;

final class CatalogController
{
    private const FIELD_TYPES = ['text', 'date', 'number', 'url'];

    public function __construct(private Context $c)
    {
    }

    private function row(array $b): array
    {
        $category = Validate::oneOf($b['category'] ?? null, $this->c->settings()->get('categories'), 'project type');
        $fields = [];
        foreach (is_array($b['fields'] ?? null) ? $b['fields'] : [] as $f) {
            $label = Validate::text($f['label'] ?? '', 'Field label', 120);
            $type = in_array($f['type'] ?? '', self::FIELD_TYPES, true) ? $f['type'] : 'text';
            $fields[] = ['label' => $label, 'required' => !empty($f['required']), 'type' => $type];
        }
        $days = ($b['days'] ?? null) === null || $b['days'] === '' ? null : Validate::leadTime($b['days'], 'Lead time');
        return [
            'category' => $category,
            'name'     => Validate::text($b['name'] ?? '', 'Material name', 200),
            'days'     => $days,
            'note'     => Validate::text($b['note'] ?? '', 'Notes', 300, false),
            'brief'    => implode(', ', array_column($fields, 'label')),
            'fields'   => Db::json($fields),
        ];
    }

    public function create(array $p, array $b): array
    {
        $this->c->authorize('settings.catalog');
        $id = (int) $this->c->db->insert('materials', $this->row($b));
        $m = Materials::find($this->c->db, $id);
        $this->c->audit('catalog.created', $m['name']);
        return ['material' => $m];
    }

    public function update(array $p, array $b): array
    {
        $this->c->authorize('settings.catalog');
        $id = (int) $p['id'];
        if (!Materials::find($this->c->db, $id)) {
            throw new ApiException(404, 'Material not found');
        }
        $this->c->db->update('materials', $this->row($b), 'id', $id);
        $m = Materials::find($this->c->db, $id);
        $this->c->audit('catalog.updated', $m['name']);
        return ['material' => $m];
    }

    /** Existing requests keep their own snapshot of the material, so deleting is safe for history. */
    public function delete(array $p, array $b): array
    {
        $this->c->authorize('settings.catalog');
        $id = (int) $p['id'];
        $m = Materials::find($this->c->db, $id);
        if (!$m) {
            throw new ApiException(404, 'Material not found');
        }
        $this->c->db->run('DELETE FROM materials WHERE id = ?', [$id]);
        $this->c->audit('catalog.deleted', $m['name']);
        return ['ok' => true];
    }
}
