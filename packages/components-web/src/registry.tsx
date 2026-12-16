'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ReactNode } from 'react';
import type { P } from './shared.js';
import { Stack } from './components/Stack.js';
import { Grid } from './components/Grid.js';
import { Card } from './components/Card.js';
import { Details } from './components/Details.js';
import { Heading } from './components/Heading.js';
import { Text } from './components/Text.js';
import { Button } from './components/Button.js';
import { Link } from './components/Link.js';
import { Alert } from './components/Alert.js';
import { Badge } from './components/Badge.js';
import { Stat } from './components/Stat.js';
import { Divider } from './components/Divider.js';
import { EmptyState } from './components/EmptyState.js';
import { DataList } from './components/DataList.js';
import { DataTable } from './components/DataTable.js';
import { Pager } from './components/Pager.js';
import { Chart } from './components/Chart.js';
import { Form } from './components/Form.js';
import { TextField } from './components/forms/TextField.js';
import { TextArea } from './components/forms/TextArea.js';
import { NumberField } from './components/forms/NumberField.js';
import { DateField } from './components/forms/DateField.js';
import { Checkbox } from './components/forms/Checkbox.js';
import { Select } from './components/forms/Select.js';

/** Every component a screen can name. One file each, in components/ (forms in components/forms/). */
export const registry: Record<string, (p: P) => ReactNode> = {
  Stack, Grid, Card, Details, Heading, Text, Button, Link, Alert, Badge, Stat, Divider, EmptyState, DataList, DataTable, Pager, Chart, Form, TextField, TextArea, NumberField, DateField, Checkbox, Select,
};

/** A team's own component. The shells add it here; a screen that names it then draws it. */
export function registerComponent(type: string, Component: (p: { props: Record<string, any> }) => ReactNode) {
  registry[type] = (p) => <Component props={p.props} />;
}
